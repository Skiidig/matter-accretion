import { describe, expect, it } from 'vitest';
import { tourPose, locateTour } from './accretionTour';

describe('ACCRETION scroll choreography', () => {
  it('opens the field within Continuum and holds it until Return', () => {
    expect(tourPose(3, 0)).toEqual(tourPose(2, 1));
    expect(tourPose(3, 0.65).dispersion).toBe(1);
    expect(tourPose(3, 1).dispersion).toBe(1);
    expect(tourPose(4, 0).dispersion).toBe(1);
  });

  it('completes reformation before the end of Return and reverses continuously', () => {
    expect(tourPose(4, 0.44).dispersion).toBeGreaterThan(0);
    expect(tourPose(4, 0.80).dispersion).toBe(0);
    expect(tourPose(3, 0.23).dispersion).toBeLessThan(tourPose(3, 0.55).dispersion);
  });

  it('uses real section bounds and reaches the Laboratory section', () => {
    const bounds = [0,900,1900,2730,3850,4900].map((top) => ({ top, height: 900 }));
    expect(locateTour(bounds,750,800).chapter).toBe(1);
    expect(locateTour(bounds,3380,800).chapter).toBe(3);
    expect(locateTour(bounds,4550,800).chapter).toBe(5);
  });
});
