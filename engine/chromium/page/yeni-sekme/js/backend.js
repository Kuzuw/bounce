/** Uygulamanın Rust çekirdeğinin yerini tutar: ui/js altından gelen dosyalar burada tarayıcının kendi kaydını bulur. */
const kept = globalThis.chrome?.storage?.local;

const COMMANDS = {
  data_load: async ({ name }) => (kept ? (await kept.get(name))[name] : JSON.parse(localStorage.getItem(name) ?? 'null')) ?? null,
  data_save: async ({ name, value }) => { if (kept) await kept.set({ [name]: value }); else localStorage.setItem(name, JSON.stringify(value)); },
  fonts_list: async () => [],
};
export const call = async (command, args) => { if (!COMMANDS[command]) throw new Error(command); return COMMANDS[command](args); };

/** İndirilenlere kaydeder. */
export async function saveFile(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' })), link = document.createElement('a');
  Object.assign(link, { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
