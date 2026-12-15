import * as ort from './ort.wasm.min.mjs';
ort.env.wasm.numThreads=1;
ort.env.wasm.wasmPaths=new URL('./',import.meta.url).href;

async function score(session,file){
  const bitmap=await createImageBitmap(file);
  const side=448,n=side*side;
  const ctx=new OffscreenCanvas(side,side).getContext('2d');
  ctx.imageSmoothingQuality='high';
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,side,side);
  ctx.drawImage(bitmap,0,0,side,side);
  bitmap.close();
  const pixels=ctx.getImageData(0,0,side,side).data;
  const input=new Float32Array(3*n);
  let sum=0;
  for(const flip of [false,true]){
    for(let i=0;i<n;i++){
      const j=4*(flip?i+side-1-2*(i%side):i);
      input[i]=(pixels[j]/255-.485)/.229;
      input[n+i]=(pixels[j+1]/255-.456)/.224;
      input[2*n+i]=(pixels[j+2]/255-.406)/.225;
    }
    const photo=new ort.Tensor('float32',input,[1,3,side,side]);
    const {logits}=await session.run({photo});
    sum+=logits.data[0];
    photo.dispose(); logits.dispose();
  }
  if(!Number.isFinite(sum))throw Error('Invalid score');
  return sum>=0;
}
self.onmessage=async({data})=>{
  try{
    const bytes=new Uint8Array(44270833);
    await Promise.all([0,1,2,3].map(async i=>{
      const response=await fetch(new URL('model-'+i+'.bin',import.meta.url));
      if(!response.ok)throw Error('Download failed');
      const part=new Uint8Array(await response.arrayBuffer());
      if(part.length!==Math.min(11200000,bytes.length-i*11200000))throw Error('Incomplete model');
      bytes.set(part,i*11200000);
    }));
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!=='c4031f1c9c868af60afced221410ac34ecb6173048ff4cf77c8d7c313efca5ce')throw Error('Unexpected model');
    const session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
    const hits=[];
    for(const [i,file] of data.entries()){
      postMessage({index:i});
      if(await score(session,file))hits.push(i+1);
    }
    postMessage({hits});
  }catch(error){
    console.warn('Container screening unavailable',error.message);
    postMessage({failed:true});
  }
};
