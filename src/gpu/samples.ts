// Four samples give five coverage levels before spatial dithering.
const MAX_SAMPLES = 4;

/** The highest common sample count, or ordinary storage if multisampling is unavailable. */
export function sampleCount(colour: Int32Array | null, depth: Int32Array | null): number {
  // A driver can round an unsupported request up differently for each attachment.
  for (let count = MAX_SAMPLES; count > 0; count--) {
    if (colour?.includes(count) && depth?.includes(count)) return count;
  }
  return 0;
}
