// Harf kulağı: 16 kHz tek kanal WAV'ı dinler, her 20 ms için istenen harflerin olasılığını yazar.
// Kelimeleri seçmez; söz motorunun duyduğu ya da kullanıcının yazdığı söz bu çizelgeyle
// sese oturtulur. Model: Meta Omnilingual ASR 300M CTC (Apache 2.0).
//
//   harf MODEL HARFLER.txt SES.wav CIKTI [iş parçacığı]
//
// HARFLER: her satırda "harf numara" (modelin tokens.txt dosyasından seçilmiş).
// ÇIKTI: "HARF1", kare sayısı, sütun sayısı (u32), sütunların Unicode değerleri (u32, ilki 0:
// sessizlik), sonra kare kare log olasılıklar (i16, binde bir).
#include <onnxruntime_cxx_api.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iterator>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace {

constexpr int kRate = 16000;
constexpr int kStep = 320;  // Modelin bir karesi: 20 ms.
// Uzun ses örtüşen pencerelerle dinlenir; kenardaki kareler bağlamsız kaldığından atılır.
constexpr int kWindow = 18 * 50;
constexpr int kEdge = 2 * 50;

std::vector<char> slurp(const char* path) {
  std::ifstream file(path, std::ios::binary);
  if (!file) throw std::runtime_error(std::string("açılamadı: ") + path);
  return {std::istreambuf_iterator<char>(file), {}};
}

template <class T>
T at(const std::vector<char>& bytes, size_t offset) {
  T value{};
  if (offset + sizeof(T) <= bytes.size()) std::memcpy(&value, &bytes[offset], sizeof(T));
  return value;
}

std::vector<float> read_wav(const char* path) {
  const auto bytes = slurp(path);
  if (bytes.size() < 12 || std::memcmp(&bytes[8], "WAVE", 4)) throw std::runtime_error("WAV değil");
  bool fits = false;
  for (size_t p = 12; p + 8 <= bytes.size();) {
    const size_t size = at<uint32_t>(bytes, p + 4), body = p + 8;
    if (!std::memcmp(&bytes[p], "fmt ", 4)) {
      fits = at<uint16_t>(bytes, body) == 1 && at<uint16_t>(bytes, body + 2) == 1 &&
             at<uint32_t>(bytes, body + 4) == kRate && at<uint16_t>(bytes, body + 14) == 16;
    } else if (!std::memcmp(&bytes[p], "data", 4)) {
      if (!fits) break;
      const size_t count = std::min(size, bytes.size() - body) / 2;
      std::vector<float> samples(count);
      for (size_t i = 0; i < count; i++) samples[i] = at<int16_t>(bytes, body + i * 2) / 32768.0f;
      return samples;
    }
    p = body + size + (size & 1);
  }
  throw std::runtime_error("16 kHz, tek kanal, 16 bit WAV bekleniyor");
}

struct Letter {
  uint32_t code;
  int64_t token;
};

std::vector<Letter> read_letters(const char* path) {
  std::ifstream file(path);
  std::vector<Letter> letters;
  for (std::string line; std::getline(file, line);) {
    const auto space = line.rfind(' ');
    if (space == std::string::npos) continue;
    letters.push_back({static_cast<uint32_t>(std::stoul(line.substr(0, space))), std::stoll(line.substr(space + 1))});
  }
  if (letters.empty()) throw std::runtime_error("harf listesi boş");
  return letters;
}

template <class T>
void put(std::ofstream& out, T value) {
  out.write(reinterpret_cast<const char*>(&value), sizeof(T));
}

#ifdef _WIN32
std::wstring model_path(const char* path) { return {path, path + std::strlen(path)}; }
#else
std::string model_path(const char* path) { return path; }
#endif

int run(int argc, char** argv) {
  if (argc < 5) {
    std::fprintf(stderr, "harf MODEL HARFLER.txt SES.wav CIKTI [is parcacigi]\n");
    return argc < 2 ? 1 : 0;
  }
  const auto samples = read_wav(argv[3]);
  const auto letters = read_letters(argv[2]);
  const int cores = static_cast<int>(std::thread::hardware_concurrency());

  Ort::Env env(ORT_LOGGING_LEVEL_ERROR, "harf");
  Ort::SessionOptions options;
  options.SetIntraOpNumThreads(argc > 5 ? std::atoi(argv[5]) : std::max(1, cores * 5 / 8));
  options.SetGraphOptimizationLevel(GraphOptimizationLevel::ORT_ENABLE_ALL);
  // Pencereler farklı uzunlukta; önceden ayrılan bellek boşuna şişmesin.
  options.DisableMemPattern();
  Ort::Session session(env, model_path(argv[1]).c_str(), options);
  Ort::AllocatorWithDefaultOptions allocator;
  const auto in = session.GetInputNameAllocated(0, allocator), out = session.GetOutputNameAllocated(0, allocator);
  const char* inputs[] = {in.get()};
  const char* outputs[] = {out.get()};
  const auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);

  const int frames = static_cast<int>((samples.size() + kStep - 1) / kStep);
  const size_t width = letters.size();
  constexpr int16_t kNever = -32000;
  std::vector<int16_t> table(static_cast<size_t>(frames) * width, kNever);
  // Her kare iki kez, başka pencerelerin içinde dinlenir ve ortalaması alınır: efektli vokalde
  // model tek dinleyişte kararsız kalıp bir öbek kayabiliyor.
  std::vector<float> chance(table.size(), 0.0f);
  std::vector<uint8_t> heard_times(frames, 0);

  constexpr int kMiddle = kWindow - 2 * kEdge;
  std::vector<int> starts;
  for (int from = 0; from < frames; from += kMiddle) starts.push_back(from);
  for (int from = -kMiddle / 2; from < frames; from += kMiddle) starts.push_back(from);
  int finished = 0;
  for (int start : starts) {
    const int from = std::max(0, start), until = std::min(frames, start + kMiddle);
    const int first = std::max(0, from - kEdge), last = std::min(frames, until + kEdge);
    const size_t begin = static_cast<size_t>(first) * kStep, end = std::min(samples.size(), static_cast<size_t>(last) * kStep);
    std::vector<float> part(samples.begin() + begin, samples.begin() + end);
    // Model en az birkaç kare ister.
    if (part.size() < 20 * kStep) part.resize(20 * kStep, 0.0f);
    double sum = 0, square = 0;
    for (float x : part) sum += x;
    const double mean = sum / part.size();
    for (float x : part) square += (x - mean) * (x - mean);
    const double scale = 1.0 / std::sqrt(square / part.size() + 1e-5);
    for (float& x : part) x = static_cast<float>((x - mean) * scale);

    const int64_t shape[] = {1, static_cast<int64_t>(part.size())};
    auto input = Ort::Value::CreateTensor<float>(memory, part.data(), part.size(), shape, 2);
    auto result = session.Run(Ort::RunOptions{nullptr}, inputs, &input, 1, outputs, 1);
    const auto size = result[0].GetTensorTypeAndShapeInfo().GetShape();
    const float* logits = result[0].GetTensorData<float>();
    const int heard = static_cast<int>(size[1]);
    const int64_t all = size[2];

    const int stop = std::min(until, first + heard);
    for (int f = from; f < stop; f++) {
      const float* row = logits + static_cast<int64_t>(f - first) * all;
      const float top = *std::max_element(row, row + all);
      double total = 0;
      for (int64_t k = 0; k < all; k++) total += std::exp(static_cast<double>(row[k] - top));
      const double base = top + std::log(total);
      for (size_t c = 0; c < width; c++) {
        if (letters[c].token < 0 || letters[c].token >= all) continue;
        chance[f * width + c] += static_cast<float>(std::exp(row[letters[c].token] - base));
      }
      heard_times[f]++;
    }
    std::fprintf(stderr, "progress = %d%%\n", static_cast<int>(100 * ++finished / static_cast<int>(starts.size())));
    std::fflush(stderr);
  }
  for (int f = 0; f < frames; f++) {
    // Hiç dinlenemeyen kare sessizlik sayılır.
    if (!heard_times[f]) table[f * width] = 0;
    for (size_t c = 0; heard_times[f] && c < width; c++) {
      const double mean = chance[f * width + c] / heard_times[f];
      table[f * width + c] = static_cast<int16_t>(std::max(-32.0, std::log(mean + 1e-14)) * 1000.0);
    }
  }

  std::ofstream file(argv[4], std::ios::binary);
  file.write("HARF1", 5);
  put(file, static_cast<uint32_t>(frames));
  put(file, static_cast<uint32_t>(width));
  for (const auto& letter : letters) put(file, letter.code);
  file.write(reinterpret_cast<const char*>(table.data()), static_cast<std::streamsize>(table.size() * sizeof(int16_t)));
  file.close();
  if (!file) throw std::runtime_error("çıktı yazılamadı");
  return 0;
}

}  // namespace

int main(int argc, char** argv) {
  try {
    return run(argc, argv);
  } catch (const std::exception& error) {
    std::fprintf(stderr, "harf: %s\n", error.what());
    return 2;
  }
}
