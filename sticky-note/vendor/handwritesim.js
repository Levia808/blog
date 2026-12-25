// Browser port of HandWriteSim, src/handwritesim/core/ink.py
// https://github.com/bamboostrip/Handwriting-simulator/tree/c267e7637ac394b37176d7ea1b74599170094f81
// Copyright (c) 2026 bamboostrip. MIT, see handwritesim-LICENSE.txt.
// Adapted for Canvas: per-run seeds, elastic displacement and ink density.
(() => {
  'use strict';
  const tau = 2*Math.PI;
  const scratch = document.createElement('canvas');
  const pen = scratch.getContext('2d',{willReadFrequently:true});

  function field(length, random) {
    const values = new Float32Array(length);
    let sum=0, squares=0;
    for(let i=0; i<length; i++) {
      const v=Math.sqrt(-2*Math.log(1-random()))*Math.cos(tau*random());
      values[i]=v;
      sum+=v;
      squares+=v*v;
    }
    const deviation=Math.sqrt(squares/length-(sum/length)**2);
    if(deviation>1e-6) for(let i=0;i<length;i++) values[i]/=deviation;
    return values;
  }

  function sample(grid, i, stride, x, y) {
    const top=grid[i]*(1-x)+grid[i+1]*x;
    const bottom=grid[i+stride]*(1-x)+grid[i+stride+1]*x;
    return Math.max(-2.5,Math.min(2.5,top*(1-y)+bottom*y));
  }

  // Move the ink, distributing each pixel's coverage between four neighbours.
  function warpElastic(image, em, random) {
    const {data,width,height}=image;
    // Keep angular turns and tapered tips crisp in the brush fonts.
    const step=Math.max(2,Math.round(em*.55)), strength=em*.003*4;
    const stride=Math.ceil(width/step)+2, count=stride*(Math.ceil(height/step)+2);
    const dx=field(count,random), dy=field(count,random);
    const alpha=new Float32Array(width*height);
    const phase=tau*random(), cycles=.5+1.3*random(), gain=1-.035*random();
    for(let x=0;x<width;x++) {
      const wave=.5+.5*Math.sin(tau*cycles*x/width+phase);
      const flow=gain*(1-.1*(.3+.7*wave));
      const u=x/step, col=Math.floor(u);
      for(let y=0;y<height;y++) {
        const a=data[(y*width+x)*4+3]*flow;
        if(!a) continue;
        const v=y/step, row=Math.floor(v), i=row*stride+col;
        const sx=x+strength*sample(dx,i,stride,u-col,v-row);
        const sy=y+strength*sample(dy,i,stride,u-col,v-row);
        const ix=Math.floor(sx), iy=Math.floor(sy), k=iy*width+ix;
        if(ix<0 || iy<0 || ix>=width-1 || iy>=height-1) continue;
        const tx=sx-ix, ty=sy-iy;
        alpha[k]+=a*(1-tx)*(1-ty);
        alpha[k+1]+=a*tx*(1-ty);
        alpha[k+width]+=a*(1-tx)*ty;
        alpha[k+width+1]+=a*tx*ty;
      }
    }
    for(let i=0;i<alpha.length;i++) {
      data[4*i]=40; data[4*i+1]=38; data[4*i+2]=33;
      data[4*i+3]=alpha[i];
    }
  }

  // Base the scratch resolution on the ink texture, independent of viewport pixels.
  window.drawHandwrittenRun = function(ctx,text,x,y,em,family,seed) {
    const random=()=> ((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
    const unit=em*ctx.getTransform().a<60 ? 56 : 96;
    pen.font=unit+'px '+family;
    pen.textAlign='center';
    pen.textBaseline='middle';
    const m=pen.measureText(text);
    // Leave more margin than the maximum displacement on all sides.
    const pad=Math.ceil(unit*.08);
    const left=Math.ceil(m.actualBoundingBoxLeft)+pad, top=Math.ceil(m.actualBoundingBoxAscent)+pad;
    const width=left+Math.ceil(m.actualBoundingBoxRight)+pad;
    const height=top+Math.ceil(m.actualBoundingBoxDescent)+pad;
    if(scratch.width<width) scratch.width=width;
    if(scratch.height<height) scratch.height=height;
    // Clear the previous run too. Filtered sampling can read beyond the source rectangle.
    pen.clearRect(0,0,scratch.width,scratch.height);
    pen.font=unit+'px '+family;
    pen.textAlign='center';
    pen.textBaseline='middle';
    pen.fillStyle='#282621';
    pen.fillText(text,left,top);
    if(!/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(text)) {
      const image=pen.getImageData(0,0,width,height);
      warpElastic(image,unit,random);
      pen.putImageData(image,0,0);
    }
    const word=text.length>1;
    ctx.save();
    ctx.translate(x+em*(random()-.5)*.033,y+em*(random()-.5)*.082);
    ctx.rotate((random()-.5)*(word ? .035 : .135));
    const scale=em/unit*(1+(random()-.5)*(word ? .025 : .095));
    ctx.scale(scale,scale);
    ctx.drawImage(scratch,0,0,width,height,-left,-top,width,height);
    ctx.restore();
  };
})();
