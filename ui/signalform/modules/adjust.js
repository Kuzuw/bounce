// The adjustment layer: a layer with no picture of its own. Its Look and Effects are applied to
// everything below it in the stack, inside its frame (the whole stage by default). Opacity mixes the
// adjusted picture with the original; corner radius and edge feather shape the area it covers.
// The stage does the work (Stage.compose); this module only gives the layer a name and a place.
export default {
  id: 'adjust',
  name: 'Adjustment layer',
  tagline: 'Its effects apply to every layer below it.',
  adjustment: true,
  params: [],
  create() {
    return { render() {}, resize() {}, dispose() {} };
  }
};
