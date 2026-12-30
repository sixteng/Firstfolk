import { renderGroup, uniform } from 'three/tsl';
import * as THREE from 'three/webgpu';

/**
 * A uniform every object reads the same, written to the graphics card once per
 * pass. three's plain `uniform()` gives each object a copy of its own: one that
 * changes every frame (the clock, the wind) was then written hundreds of times
 * a frame, and those writes were most of what a frame cost in Firefox.
 */
export const sharedUniform = ((value: never) => uniform(value).setGroup(renderGroup)) as typeof uniform;

/**
 * A material whose nodes read only shared uniforms and the object's own
 * attributes. three can't tell, so it goes through every uniform and buffer of
 * every object with a node material in every pass. With this it looks an object
 * over again only when its place, attributes, material or lights changed.
 * Don't use it on a material with a plain `uniform()` of its own.
 */
export function steady<M extends THREE.NodeMaterial>(material: M): M {
  const setup = material.setupObserver.bind(material);
  material.setupObserver = (builder) => {
    const observer = setup(builder);
    observer.hasNode = false;
    return observer;
  };
  return material;
}

/** The same for the material three draws shadows with: it borrows the nodes of each thing that casts one. */
export function steadyShadows(): void {
  const proto = THREE.NodeMaterial.prototype as THREE.NodeMaterial & { steadyShadows?: boolean };
  if (proto.steadyShadows) return;
  proto.steadyShadows = true;
  const setup = proto.setupObserver;
  proto.setupObserver = function (builder) {
    const observer = setup.call(this, builder);
    if ((this as { isShadowPassMaterial?: boolean }).isShadowPassMaterial) observer.hasNode = false;
    return observer;
  };
}
