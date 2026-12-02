import { clamp, expDamp } from '../../experience/math';

export const FIELD_MIN = [-1.25, -1.04, -0.68] as const;
export const FIELD_MAX = [1.25, 1.04, 0.68] as const;
type Point = [number, number, number];
type Density = (x: number, y: number, z: number) => number;

function smooth(a: number, b: number, x: number): number {
  const v = clamp((x-a)/(b-a), 0, 1);
  return v*v*(3-2*v);
}

function wave(phase: number, shift: number): number {
  return Math.sin(phase-shift) - Math.sin(phase);
}

function curve(x: number, z: number): number {
  return 0.13*Math.sin(2.8*x+1.7*z) - 0.25*x + 0.085*x*z;
}

/** Inverse of the unforced GLSL pose for density picking. Keep constants paired with flow.glsl. */
export function referencePoint(x: number, y: number, z: number, time: number, dispersion: number): Point {
  if (dispersion > 0) {
    x = (x-dispersion*(0.56*Math.sin(2.6*y+3.25*z)+0.11*y)) / (1+0.24*dispersion);
    y = (y-dispersion*(-0.14*Math.sin(3.9*x+1.4*z)+0.20*z)) / (1-0.09*dispersion);
  }
  if (time !== 0) {
    z -= 0.019*wave(3.1*x+2.5*y,0.23*time) + 0.008*wave(7.2*x-5.0*y,0.37*time);
    const lane = y-curve(x,z);
    const mobile = 0.30+0.70*smooth(0.17,0.66,Math.abs(lane+0.08));
    const shift = mobile*(0.061*wave(4.4*lane-2.35*z,0.28*time)
      + 0.023*wave(8.2*lane+5.1*z+0.8,0.43*time));
    const stretch = 1+mobile*0.039*wave(3.2*lane+3.8*z,0.197*time);
    x = (x-shift)/stretch;
    y = lane+curve(x,z);
  }
  return [x,y,z];
}

export function densityReader(bytes: Uint8Array, size: readonly [number, number, number]): Density {
  const [nx, ny, nz] = size;
  return (x, y, z) => {
    const u = (x-FIELD_MIN[0])/(FIELD_MAX[0]-FIELD_MIN[0]);
    const v = (y-FIELD_MIN[1])/(FIELD_MAX[1]-FIELD_MIN[1]);
    const w = (z-FIELD_MIN[2])/(FIELD_MAX[2]-FIELD_MIN[2]);
    if (u < 0 || u > 1 || v < 0 || v > 1 || w < 0 || w > 1) return 0;
    const ix = clamp(Math.floor(u*nx),0,nx-1);
    const iy = clamp(Math.floor(v*ny),0,ny-1);
    const iz = clamp(Math.floor(w*nz),0,nz-1);
    const encoded = bytes[4*(ix+nx*(iy+ny*iz))]! / 255;
    return 6*encoded*encoded;
  };
}

export function fieldContact(x: number, y: number, time: number, dispersion: number, read: Density, densityScale = 1) {
  if (Math.abs(x) > 2 || Math.abs(y) > 1.2) return null;
  function ray(px: number, py: number) {
    let opacity = 0;
    let sum = 0;
    let weight = 0;
    let peak = 0;
    const samples = 30;
    for (let i = 0; i < samples; i += 1) {
      const z = FIELD_MAX[2] - (i+0.5)*(FIELD_MAX[2]-FIELD_MIN[2])/samples;
      const rho = read(...referencePoint(px,py,z,time,dispersion)) * densityScale;
      const contribution = rho*rho*Math.exp(-opacity);
      sum += contribution*z;
      weight += contribution;
      peak = Math.max(peak,rho);
      opacity += rho*(0.39-0.24*dispersion);
    }
    return { z: weight > 0 ? sum/weight : 0, proximity: smooth(0.029,0.39,peak) };
  }

  const direct = ray(x,y);
  if (direct.proximity > 0.27) return direct;

  // Texture-space wisps can be narrower than a fingertip. Adjacent rays
  // give a small soft margin without treating empty canvas as matter.
  let best = direct;
  for (const [dx,dy] of [[0.068,0],[-0.068,0],[0,0.068],[0,-0.068]] as const) {
    const nearby = ray(x+dx,y+dy);
    if (nearby.proximity*0.55 > best.proximity) best = { ...nearby, proximity: nearby.proximity*0.55 };
  }
  return best.proximity > 0.002 ? best : null;
}

export function stepDispersion(current: number, target: number, dt: number): number {
  const next = expDamp(current,target,dt,target > current ? 0.29 : 0.42);
  return Math.abs(next-target) < 0.0005 ? target : next;
}
