// Etsy accepts videos of 5 to 15 seconds. The length is read from the MP4 file itself, without playing it.
export const MIN_VIDEO=5,MAX_VIDEO=15;
// Finds a box between two positions. Reads only box headers, so a large file is never loaded.
async function findBox(blob,name,start,end){
  for(let at=start,n=0;at+8<=end&&n<200;n++){
    const view=new DataView(await blob.slice(at,Math.min(at+16,end)).arrayBuffer());
    const type=String.fromCharCode(...[4,5,6,7].map(i=>view.getUint8(i)));let size=view.getUint32(0),header=8;
    if(size===1){if(view.byteLength<16)return null;size=Number(view.getBigUint64(8));header=16}
    if(size===0)size=end-at;
    if(size<header)return null;
    if(type===name)return {start:at+header,end:Math.min(at+size,end)};
    at+=size;
  }
  return null;
}
// Seconds, or null when the file does not state its length.
export async function videoSeconds(blob){
  const moov=await findBox(blob,"moov",0,blob.size),mvhd=moov&&await findBox(blob,"mvhd",moov.start,moov.end);if(!mvhd)return null;
  const view=new DataView(await blob.slice(mvhd.start,Math.min(mvhd.start+32,mvhd.end)).arrayBuffer()),long=view.byteLength&&view.getUint8(0)===1;
  if(view.byteLength<(long?32:20))return null;
  const scale=view.getUint32(long?20:12),length=long?Number(view.getBigUint64(24)):view.getUint32(16);
  return scale&&length&&length!==0xffffffff?length/scale:null;
}
export async function verifiedVideo(file){
  if(!file||file.type!=="video/mp4"||file.size<12||file.size>15*1024*1024)throw Error("Select an MP4 video no larger than 15 MB.");
  const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
  if(String.fromCharCode(...header.slice(4,8))!=="ftyp")throw Error("Invalid MP4 container.");
  const seconds=await videoSeconds(file);
  if(seconds!==null&&(seconds<MIN_VIDEO-.1||seconds>MAX_VIDEO+.1))throw Error("The video is "+Math.round(seconds*10)/10+" seconds long. Etsy accepts "+MIN_VIDEO+" to "+MAX_VIDEO+" seconds.");
  return {name:file.name,mime:file.type,blob:file,kind:"video"};
}
