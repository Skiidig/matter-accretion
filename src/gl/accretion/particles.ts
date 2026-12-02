const SEED = 0x5ea0c1e7;
export const POPULATION = 212_000;

/** One density- and gradient-weighted draw from the baked field. The indexed vertex order is stable. */
export function sampleParticles(voxels: Uint8Array, size: readonly [number, number, number]): Float32Array {
  const [nx, ny, nz] = size;
  const cdf = new Float32Array(nx*ny*nz);
  let total = 0;
  const plane = nx*ny;
  const rowBytes = 4*nx;
  const planeBytes = 4*plane;
  for (let i = 0; i < cdf.length; i += 1) {
    const offset = 4*i;
    const rootDensity = voxels[offset]! / 255;
    if (rootDensity > 0.026) {
      const x = i % nx;
      const y = Math.floor(i/nx) % ny;
      const z = Math.floor(i/plane);
      const dx = voxels[offset + (x < nx-1 ? 4 : 0)]! - voxels[offset - (x > 0 ? 4 : 0)]!;
      const dy = voxels[offset + (y < ny-1 ? rowBytes : 0)]! - voxels[offset - (y > 0 ? rowBytes : 0)]!;
      const dz = voxels[offset + (z < nz-1 ? planeBytes : 0)]! - voxels[offset - (z > 0 ? planeBytes : 0)]!;
      const gradient = Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dz)) / 255;
      const boundary = Math.min(1, gradient / (0.10+0.43*rootDensity));
      const strand = voxels[offset+1]! / 255;
      // Keep a sparse sheath, but allocate more grains to loaded strands and interfaces.
      total += (rootDensity-0.026) * (0.38+0.65*boundary+1.9*strand);
    }
    cdf[i] = total;
  }
  if (total === 0) throw new Error('The shared density field is empty.');

  let state = SEED;
  function next(): number {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  }

  const positions = new Float32Array(POPULATION*4);
  for (let i = 0; i < positions.length; i += 4) {
    const target = next()*total;
    let lo = 0;
    let hi = cdf.length-1;
    while (lo < hi) {
      const mid = (lo+hi) >>> 1;
      if (cdf[mid]! <= target) lo = mid+1;
      else hi = mid;
    }
    positions[i] = (lo % nx + next()) / nx;
    positions[i+1] = (Math.floor(lo/nx) % ny + next()) / ny;
    positions[i+2] = (Math.floor(lo/plane) + next()) / nz;
    positions[i+3] = next();
  }
  return positions;
}
