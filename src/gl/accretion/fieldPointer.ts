import { clamp, expDamp } from '../../experience/math';
import { createReleaseSpring } from '../../experience/spring';
import { fieldContact } from './motion';

type Density = Parameters<typeof fieldContact>[4];

export class FieldPointer {
  readonly center = [0,0,0] as [number,number,number];
  readonly direction = [1,0] as [number,number];
  energy = 0;
  amount = 0;
  private readonly spring = createReleaseSpring();
  private client: [number,number] | null = null;
  private origin: [number,number] | null = null;
  private heading = [1,0] as [number,number];
  private pointerId: number | null = null;

  get dragging(): boolean { return this.pointerId !== null; }

  constructor(private readonly canvas: HTMLCanvasElement, private readonly read: Density, active: () => boolean, signal: AbortSignal) {
    const events = { signal };
    canvas.addEventListener('pointermove', (event) => {
      if (!active() || !event.isPrimary || (this.dragging && event.pointerId !== this.pointerId)
        || (event.pointerType === 'touch' && !this.dragging)) return;
      const last = this.client;
      this.client = [event.clientX,event.clientY];
      const start = this.origin ?? last;
      if (start) {
        const dx = event.clientX-start[0];
        const dy = start[1]-event.clientY;
        const length = Math.hypot(dx,dy);
        if (length > 3) this.heading = [dx/length,dy/length];
      }
    },events);
    canvas.addEventListener('pointerdown', (event) => {
      if (!active() || !event.isPrimary || event.button !== 0 || this.dragging) return;
      this.client = [event.clientX,event.clientY];
      this.origin = this.client;
      this.pointerId = event.pointerId;
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Ignore synthetic or already-cancelled pointer capture requests.
      }
    },events);
    const release = (event: PointerEvent) => {
      if (event.pointerId === this.pointerId) this.release();
    };
    canvas.addEventListener('pointerup', release,events);
    canvas.addEventListener('pointercancel', release,events);
    canvas.addEventListener('lostpointercapture', release,events);
    canvas.addEventListener('pointerleave', () => { if (!this.dragging) this.client = null; },events);
    window.addEventListener('blur', () => this.release(),events);
  }

  release(): void {
    const id = this.pointerId;
    this.pointerId = null;
    this.origin = null;
    this.client = null;
    if (id !== null && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
  }

  /** End active capture without clearing current deformation or amber energy (used when paused). */
  freeze(): void {
    this.release();
  }

  reset(): void {
    this.release();
    this.spring.reset(0);
    this.center[0] = this.center[1] = this.center[2] = 0;
    this.direction[0] = this.heading[0] = 1;
    this.direction[1] = this.heading[1] = 0;
    this.amount = this.energy = 0;
  }

  step(dt: number, time: number, dispersion: number, strength: number, filmX: number, filmY: number, offsetX: number, offsetY: number, densityScale = 1, maxAmount = 0.41): void {
    let target = 0;
    let energy = 0;
    if (this.client && strength > 0) {
      const bounds = this.canvas.getBoundingClientRect();
      const x = (2*(this.client[0]-bounds.left)/bounds.width-1-offsetX)*filmX;
      const y = (1-2*(this.client[1]-bounds.top)/bounds.height-offsetY)*filmY;
      const hit = fieldContact(x,y,time,dispersion,this.read,densityScale);
      if (hit) {
        const follow = this.amount < 0.002 ? 0 : 0.059;
        this.center[0] = follow ? expDamp(this.center[0],x,dt,follow) : x;
        this.center[1] = follow ? expDamp(this.center[1],y,dt,follow) : y;
        this.center[2] = follow ? expDamp(this.center[2],hit.z,dt,0.085) : hit.z;
        const travel = this.origin ? Math.hypot(this.client[0]-this.origin[0],this.client[1]-this.origin[1]) : 0;
        target = hit.proximity*strength*(this.dragging ? 0.17+0.23*clamp(travel/116,0,1) : 0.060);
        energy = this.dragging ? hit.proximity*strength*(0.39+0.53*clamp(travel/116,0,1)) : 0;
      }
    }
    const dx = expDamp(this.direction[0],this.heading[0],dt,0.078);
    const dy = expDamp(this.direction[1],this.heading[1],dt,0.078);
    const length = Math.hypot(dx,dy);
    if (length > 0.001) {
      this.direction[0] = dx/length;
      this.direction[1] = dy/length;
    }
    this.amount = clamp(this.spring.step(target,dt),0,maxAmount);
    this.energy = clamp(expDamp(this.energy,energy,dt,energy > this.energy ? 0.095 : 0.36),0,1);
    if (target === 0 && this.amount < 0.00035 && Math.abs(this.spring.velocity) < 0.002) {
      this.spring.reset(0);
      this.amount = 0;
    }
    if (this.energy < 0.001 && energy === 0) this.energy = 0;
  }
}
