// Writes every shape in the city to shapes.json, for Blender
import fs from 'fs';import * as T from '../vendor/three.module.min.js';import {Solid, model, lotX} from '../model.js';
const O=new T.Object3D(),B=3; let n=0;
class Rec extends Solid{constructor(){super();this.prims=[]}add(g,c,x=0,y=0,z=0,rx=0,ry=0,rz=0,sx=1,sy=1,sz=1){O.position.set(x,y,z);O.rotation.set(rx,ry,rz);O.scale.set(sx,sy,sz);O.updateMatrix();g.applyMatrix4(O.matrix);const a=g.attributes.position.array,f=g.index?[...g.index.array]:[...Array(a.length/3).keys()];if(c?.isColor)c='#'+c.getHexString();this.prims.push({c,k:g.type,v:Array.from(a,q=>+q.toFixed(4)),f});n+=f.length/3;return this}}
const m=model(Rec),o={};for(const[k,p]of Object.entries(m.parts))o[k]={at:p.at||[0,0,0],moves:!!p.moves,prims:p.prims};
fs.writeFileSync(new URL('./shapes.json',import.meta.url),JSON.stringify({parts:o,lamps:m.lamps}));console.log(Object.keys(o).length,'parts',n,'triangles before Blender',m.moves.length,'moving');
