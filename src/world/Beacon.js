import * as THREE from 'three';

/** Column of light over the destination chosen on the map. */
export class Beacon {
  constructor(data) {
    this.data = data;
    this.mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.6, 90, 24, 1, true).translate(0, 45, 0),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec2 vU; varying vec3 vN, vV; void main() { vU = uv; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vN = normalMatrix * normal; vV = - mv.xyz; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'varying vec2 vU; varying vec3 vN, vV; void main() { float f = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 1.5 ); gl_FragColor = vec4( vec3( 1.0, 0.36, 0.05 ) * f * pow( 1.0 - vU.y, 1.6 ) * 0.9, 1.0 ); }',
      }),
    );
    this.mesh.visible = false;
    this.mesh.renderOrder = 8;
  }

  place(t) {
    this.mesh.visible = !!t;
    if (t) this.mesh.position.set(t.x, Math.max(this.data.heightAt(t.x, t.z), this.data.waterAt(t.x, t.z)) - 0.5, t.z);
  }
}
