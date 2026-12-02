/**
 * Exception-safe ownership for WebGL resources created inside one operation.
 *
 * The renderer must not leak textures, buffers, programs or framebuffers when a
 * later allocation fails. A ledger records each resource together with the call
 * that releases it; `releaseAll` runs those calls in reverse order and is safe to
 * call twice. Allocation itself goes through `requireResource`, so a `null`
 * return is converted into an error before anything is tracked.
 */

export interface ResourceLedger {
  /** Track a resource that has already been created successfully. */
  track<T>(resource: T, release: (resource: T) => void): T;
  /** Stop tracking a resource that the owner has released itself. */
  forget(resource: unknown): void;
  /** Release everything still tracked. Best effort; never throws. */
  releaseAll(): void;
}

export function createResourceLedger(): ResourceLedger {
  const owned = new Map<unknown, () => void>();
  let released = false;

  return {
    track(resource, release) {
      if (released) {
        // The operation is already over; releasing immediately is safer than
        // silently growing a dead ledger.
        release(resource);
        return resource;
      }
      owned.set(resource, () => release(resource));
      return resource;
    },
    forget(resource) {
      owned.delete(resource);
    },
    releaseAll() {
      if (released) return;
      released = true;
      const releases = [...owned.values()].reverse();
      owned.clear();
      for (const release of releases) {
        try {
          release();
        } catch {
          // Cleanup failure must not mask the allocation failure that caused it.
        }
      }
    },
  };
}

export function requireResource<T>(value: T | null | undefined): T {
  if (!value) throw new Error('WebGL2 resource allocation failed.');
  return value;
}

interface CaptureTargetApi {
  createTexture(): WebGLTexture | null;
  deleteTexture(texture: WebGLTexture | null): void;
  createFramebuffer(): WebGLFramebuffer | null;
  deleteFramebuffer(framebuffer: WebGLFramebuffer | null): void;
}

/** The subset of WebGL state the export temporarily changes. */
interface BindingApi {
  readonly FRAMEBUFFER: number;
  readonly FRAMEBUFFER_BINDING: number;
  readonly ACTIVE_TEXTURE: number;
  readonly TEXTURE_BINDING_2D: number;
  readonly TEXTURE_2D: number;
  getParameter(pname: number): unknown;
  bindFramebuffer(target: number, framebuffer: WebGLFramebuffer | null): void;
  activeTexture(texture: number): void;
  bindTexture(target: number, texture: WebGLTexture | null): void;
}

export interface BindingSnapshot {
  framebuffer: WebGLFramebuffer | null;
  activeTexture: number;
  texture: WebGLTexture | null;
}

export function saveBindings(gl: BindingApi): BindingSnapshot {
  return {
    framebuffer: gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
    activeTexture: gl.getParameter(gl.ACTIVE_TEXTURE) as number,
    texture: gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null,
  };
}

export function restoreBindings(gl: BindingApi, snapshot: BindingSnapshot): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, snapshot.framebuffer);
  gl.activeTexture(snapshot.activeTexture);
  gl.bindTexture(gl.TEXTURE_2D, snapshot.texture);
}

export interface CaptureTarget {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /** Idempotent: safe when only the texture was allocated or release runs twice. */
  release(): void;
}

/**
 * Allocate the pair of resources a PNG export needs. If the framebuffer cannot
 * be created the just-created texture is released before the error escapes.
 */
export function acquireCaptureTarget(gl: CaptureTargetApi): CaptureTarget {
  const texture = requireResource(gl.createTexture());
  let framebuffer: WebGLFramebuffer | null = null;
  try {
    framebuffer = requireResource(gl.createFramebuffer());
  } catch (error) {
    gl.deleteTexture(texture);
    throw error;
  }
  const ownedFramebuffer: WebGLFramebuffer = framebuffer;
  let released = false;
  return {
    texture,
    framebuffer: ownedFramebuffer,
    release() {
      if (released) return;
      released = true;
      gl.deleteFramebuffer(ownedFramebuffer);
      gl.deleteTexture(texture);
    },
  };
}

/**
 * Run an export capture with temporary resources and restored bindings.
 * A failure inside `run` (including a failed CPU readback allocation) still
 * restores the previously bound framebuffer, texture unit and 2D texture, and
 * releases the temporary pair.
 */
export function withCaptureTarget<T>(
  gl: CaptureTargetApi & BindingApi,
  run: (target: CaptureTarget) => T,
): T {
  const snapshot = saveBindings(gl);
  const capture = acquireCaptureTarget(gl);
  try {
    return run(capture);
  } finally {
    restoreBindings(gl, snapshot);
    capture.release();
  }
}
