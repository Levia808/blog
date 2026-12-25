// A curl is a strip wrapped around a cylinder, followed by a straight tangent.
// Coordinates, velocities and spring displacements are in sheet widths and seconds.
(() => {
  'use strict';
  const vertex = `
    attribute vec2 uv;
    uniform float pull, edge, across, lift, tip, roll, pitch, yaw, landing;
    varying vec2 st;
    varying vec3 normal;
    varying float occlusion;

    // Preserve arc length through the bend, including the portion folded back.
    vec3 curl(vec3 p, vec2 axis, float d, float radius, float limit) {
      d = max(d, 0.);
      float theta = min(d/radius, limit);
      float tail = d-radius*theta;
      float reach = radius*sin(theta)+tail*cos(theta);
      p.xy -= axis*(d-reach);
      p.z += radius*(1.-cos(theta))+tail*sin(theta);
      return p;
    }
    mat2 rot(float a) {
      return mat2(cos(a),sin(a),-sin(a),cos(a));
    }
    vec3 surface(vec2 t) {
      vec3 p = vec3(t,0.);
      float dist = abs(t.x-across);
      float amount = clamp(mix(pull,edge,dist*.6),0.,1.04);
      // The glue holds the upper strip flat until the whole sheet is free.
      float loose = smoothstep(.14,1.,t.y);
      p.z += loose*(.038+.023*pow(t.x,4.))*(1.-amount);
      float corner = dot(t-vec2(1.),vec2(.75,.66144))+.126;
      p = curl(p,vec2(.75,.66144),corner*(1.-smoothstep(0.,.21,amount))*(1.-.87*lift),.041,2.57);
      vec2 axis = normalize(vec2((across-.5)*.56,1.));
      float lengthOnRoll = .045+(.405-.071*dist*dist)*pow(amount,.82);
      float d = dot(t-vec2(across,1.),axis)+lengthOnRoll;
      p = curl(p,axis,d,.112+.021*dist*dist,2.74*sqrt(amount));

      // The adhesive lands first. The rest unrolls without stretching the ink.
      if(landing>0.) {
        float flex=landing*(1.-smoothstep(0.,.45,amount));
        p=curl(p,vec2(0.,1.),t.y-.14,.47/max(flex,.001),1.06*flex);
        p.y-=.055*smoothstep(.55,1.,flex);
      }

      // The free end follows the glued edge with its own flexural mode.
      float bend = .54*tip + .30*pitch;
      float r = (t.y-.5)*bend;
      p.y -= (t.y-.5)*(1.-cos(r*.58));
      p.z += tip*(loose*.16+.115*(t.x-across)*(t.x-across));
      p.xy -= .5;
      p.yz = rot(.15*lift+pitch)*p.yz;
      p.xz = rot(roll)*p.xz;
      p.xy = rot(yaw)*p.xy;
      p.z = max(0., p.z+.155*lift);
      p.xy += .5;
      return p;
    }
    void main() {
      st = uv;
      vec3 p = surface(uv);
      vec3 du = surface(uv+vec2(.001,0.))-p;
      vec3 dv = surface(uv+vec2(0.,.001))-p;
      normal = normalize(cross(du,dv));
      float under = dot(uv-vec2(across,1.),normalize(vec2((across-.5)*.58,1.)))+.045+.40*pow(max(pull,0.),.82);
      occlusion = smoothstep(.35,.94,pull)*smoothstep(-.26,.08,under)*(1.-smoothstep(.0,.15,p.z));
      float w = 1.-p.z*.25;
      gl_Position = vec4((p.xy-.5)*vec2(2.,-2.)/1.6, -.9*p.z,w);
    }`;
  const fragment = `
    precision mediump float;
    uniform sampler2D printMap, pulpMap;
    uniform vec3 paper;
    varying vec2 st;
    varying vec3 normal;
    varying float occlusion;
    void main() {
      vec3 n = normalize(normal)*(gl_FrontFacing ? 1. : -1.);
      // Sample in material coordinates so the grain travels with the curl.
      const float stepUV=1./512.;
      float height=texture2D(pulpMap,st).r;
      vec2 relief=vec2(texture2D(pulpMap,st+vec2(stepUV,0.)).r,
                       texture2D(pulpMap,st+vec2(0.,stepUV)).r)-height;
      n=normalize(n+vec3(relief*.32,0.));
      vec3 ink = texture2D(printMap,st).rgb;
      vec3 base = gl_FrontFacing ? ink : mix(paper+vec3(.018,.016,.048),ink,.104);
      vec3 light = normalize(vec3(-.45,-.65,.82));
      float diffuse = max(0.,dot(n,light));
      float sheen = pow(max(0.,dot(n,normalize(light+vec3(0.,0.,1.)))),13.);
      float shade = .765+.311*diffuse+.044*sheen-.27*occlusion;
      if(!gl_FrontFacing) shade = .84+.17*diffuse+.07*sheen;
      float band = (1.-smoothstep(.136,.146,st.y))*.046;
      float grain=(height-.5)*.165;
      vec3 rgb = base*(shade-band-.036+grain)+vec3(.023,.019,.01)*sheen;
      gl_FragColor = vec4(rgb,1.);
    }`;

  // Reuse the ink layer when the paper or illustration changes.
  function printMaster(sheet,settings,cat) {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1024;
    const c=canvas.getContext('2d'), size=sheet.offsetWidth;
    c.fillStyle=settings.color;
    c.fillRect(0,0,1024,1024);
    c.scale(1024/size,1024/size);
    c.fillStyle=c.strokeStyle='#282621';
    const find=s=>sheet.querySelector('.peel-top '+s);
    c.drawImage(find('.handwriting'),0,0,size,size);
    const sig=find('.signature');
    if(settings.cat && cat.naturalWidth) {
      // Match the responsive doodle placement used by the flat paper.
      const drawing=find('.doodle');
      const width=drawing.clientWidth, height=drawing.clientHeight;
      const style=getComputedStyle(drawing);
      c.save();
      c.translate(parseFloat(style.left)+width/2,parseFloat(style.top)+height/2);
      c.rotate(-.035);
      c.drawImage(cat,-width/2,-height/2,width,height);
      c.restore();
    }
    if(settings.signature) {
      c.save();
      c.translate(sig.offsetLeft+sig.offsetWidth/2,sig.offsetTop+sig.offsetHeight/2);
      c.rotate(-Math.PI/30);
      c.translate(-sig.offsetWidth/2,-sig.offsetHeight/2);
      c.translate(0,sig.offsetHeight-size*.03);
      c.scale(sig.offsetWidth/110,size*.03/12);
      c.lineWidth=2;
      c.lineCap='round';
      c.stroke(new Path2D('M3 8Q54 -1 106 5Q62 5 43 10'));
      c.restore();
    }
    return canvas;
  }

  function mesh(gl) {
    const uv=[],indices=[], columns=36,rows=64, stride=columns+1;
    for(let j=0;j<=rows;j++) for(let i=0;i<=columns;i++){
      uv.push(i/columns,j/rows);
      if(i<columns && j<rows) {
        const k=i+j*stride;
        indices.push(k,k+stride,k+1,k+1,k+stride,k+stride+1);
      }
    }
    return NoteGL.createBufferInfoFromArrays(gl,{uv:{numComponents:2,data:uv},indices});
  }

  const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
  // Damped bending modes. Reflect a fraction of the normal velocity at contact.
  function spring(frequency,damping,restitution=0,minRebound=0) {
    let value=0, speed=0;
    return {
      get value(){return value},
      get active(){return Math.abs(speed)>.003 || Math.abs(value-this.target)>.0004},
      target:0,
      step(dt) {
        speed+=(frequency*frequency*(this.target-value)-2*damping*frequency*speed)*dt;
        value+=speed*dt;
        if(restitution && value<0) {
          value=0;
          speed*=-restitution;
          if(speed<minRebound) speed=0;
        }
        if(!this.active) {value=this.target;speed=0}
      },
      set(n){value=this.target=n;speed=0},
      kick(v){speed+=v}
    };
  }

  window.createPaperSurface=function(sheet,tile,onPrinted) {
    const canvas=document.createElement('canvas');
    canvas.className='paper3d';
    canvas.setAttribute('aria-hidden','true');
    const gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true});
    if(!gl) return null;
    const program=NoteGL.createProgramInfo(gl,[vertex,fragment]);
    if(!program) return null;
    const buffers=mesh(gl), texture=gl.createTexture();
    const pulp=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,pulp);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,tile);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.useProgram(program.program);
    NoteGL.setBuffersAndAttributes(gl,program,buffers);
    gl.enable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    sheet.insertBefore(canvas,sheet.querySelector('.grip'));

    const pull=spring(20,.51,.36), edge=spring(19,.57,.28), lift=spring(26,.76,.14);
    const tip=spring(18,.36,.47), roll=spring(18,.48), pitch=spring(20,.5), yaw=spring(16,.48);
    // Stop at contact once the next rebound would move the edge less than a pixel.
    const landing=spring(12,.14,.76,.85);
    const modes={pull,edge,lift,tip,roll,pitch,yaw,landing};
    const all=Object.values(modes);
    let across=.5, frame=0, last=0, vx=0, vy=0, color, settings, disposed=false;
    const cat=new Image();
    const svg=sheet.querySelector('.doodle').cloneNode(true);
    svg.setAttribute('xmlns','http://www.w3.org/2000/svg');
    svg.setAttribute('width','664');
    svg.setAttribute('height','476');
    svg.removeAttribute('hidden');
    cat.onload=cat.onerror=()=>{if(!disposed && settings?.cat && !sheet.hidden) upload()};
    const drawing=svg.outerHTML.replaceAll('currentColor','#282621');

    function upload() {
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,printMaster(sheet,settings,cat));
      gl.generateMipmap(gl.TEXTURE_2D);
      render();
      if(!settings.cat || cat.complete) onPrinted(settings);
    }
    function render(){
      const uniforms={across,printMap:texture,pulpMap:pulp,paper:color};
      for(const name in modes) uniforms[name]=modes[name].value;
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      NoteGL.setUniforms(program,uniforms);
      NoteGL.drawBufferInfo(gl,buffers);
      const depth=lift.value+.52*pull.value+.24*tip.value+.86*landing.value;
      canvas.style.filter=`drop-shadow(0 1px 1px rgba(46,32,13,${.17*(1-Math.min(1,depth))})) drop-shadow(${2+depth*6}px ${6+depth*16}px ${5+depth*10}px rgba(42,28,12,.23))`;
    }
    function tick(now) {
      frame=0;
      let elapsed=Math.min(.05,Math.max(0,(now-last)*.001));
      last=now;
      // Substep after slow frames rather than destabilising a stiff spring.
      while(elapsed>0) {
        const dt=Math.min(elapsed,1/180);
        elapsed-=dt;
        vx*=Math.exp(-13*dt);
        vy*=Math.exp(-13*dt);
        roll.target=-vx*.32+(across-.5)*lift.target*.19;
        pitch.target=-vy*.26;
        yaw.target=-vx*.18;
        tip.target=lift.value*.78;
        for(const mode of all) mode.step(dt);
      }
      render();
      if(all.some(m=>m.active) || Math.abs(vx)+Math.abs(vy)>.001) frame=requestAnimationFrame(tick);
    }
    function wake(){
      if(frame) return;
      last=performance.now();
      frame=requestAnimationFrame(tick);
    }
    function reset(){
      cancelAnimationFrame(frame);
      frame=vx=vy=0;
      for(const mode of all) mode.set(0);
    }
    canvas.addEventListener('webglcontextlost',()=>{
      reset();
      sheet.classList.remove('spatial');
      disposed=true;
      sheet.dispatchEvent(new Event('paperfallback'));
    });
    return {
      get valid(){return !disposed},
      print(config){
        if(config.cat && (settings?.color!==config.color || !settings?.cat)) {
          cat.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(drawing.replaceAll('var(--color)',config.color));
        }
        settings=config;
        const resolution=Math.round(sheet.offsetWidth*1.6*Math.min(2,Math.max(1.5,devicePixelRatio)));
        canvas.width=canvas.height=resolution;
        gl.viewport(0,0,resolution,resolution);
        const swatch=document.createElement('canvas').getContext('2d');
        swatch.fillStyle=config.color;
        swatch.fillRect(0,0,1,1);
        color=Array.from(swatch.getImageData(0,0,1,1).data.slice(0,3),n=>n/255);
        upload();
      },
      land(){
        landing.set(1);
        landing.target=0;
        render();
        wake();
      },
      grip(at){across=clamp(at,0,1)},
      peel(progress){
        pull.set(progress);
        edge.target=progress;
        wake();
      },
      release(held) {
        pull.target=edge.target=0;
        lift.target=held ? 1 : 0;
        if(held) tip.kick(4.8);
        else {
          // The outer edge is still rising as the adhesive meets the desk.
          tip.kick(4*pull.value+1.4*lift.value);
          vx=vy=0;
        }
        wake();
      },
      drag(dx,dy) {
        vx=clamp(vx+dx*3,-1,1);
        vy=clamp(vy+dy*3,-1,1);
        wake();
      },
      reset,
      destroy(){
        disposed=true;
        reset();
        gl.deleteTexture(texture);
        gl.deleteTexture(pulp);
        gl.deleteBuffer(buffers.indices);
        gl.deleteBuffer(buffers.attribs.uv.buffer);
        gl.deleteProgram(program.program);
        canvas.remove();
      }
    };
  };
})();
