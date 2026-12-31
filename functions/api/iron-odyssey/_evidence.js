import { GameError } from "./_engine.js";

// Original images are retained, not redrawn or re-timestamped. Only raster formats
// are admitted; file names and client-supplied MIME types are not trusted.
export const MAX_IMAGE_BYTES=3*1024*1024;
const MAX_REQUEST_BYTES=MAX_IMAGE_BYTES+65536;
const ascii=(bytes,offset,value)=>[...value].every((char,i)=>bytes[offset+i]===char.charCodeAt(0));
export function inspectImage(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length>MAX_IMAGE_BYTES||bytes.length<12)throw new GameError("Upload a PNG, JPEG or WebP screenshot no larger than 3 MiB.",415);
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(bytes.length>=45&&[137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x)&&v.getUint32(8)===13&&ascii(bytes,12,"IHDR")&&ascii(bytes,bytes.length-8,"IEND")){
   const width=v.getUint32(16),height=v.getUint32(20);
   if(!width||!height||width>8192||height>8192||width*height>40000000)throw new GameError("Screenshot dimensions are too large or invalid.",415);
   return "image/png";
 }
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217){
   // Read the Start of Frame marker, not untrusted EXIF sizes.
   let pos=2;
   while(pos+4<bytes.length){
     if(bytes[pos++]!==255)break;
     while(pos<bytes.length&&bytes[pos]===255)pos++;
     const marker=bytes[pos++];
     if(marker===218||marker===217||pos+2>bytes.length)break;
     if(marker===1||marker>=208&&marker<=215)continue;
     const length=v.getUint16(pos);
     if(length<2||pos+length>bytes.length)break;
     if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=8){
       const height=v.getUint16(pos+3),width=v.getUint16(pos+5);
       if(!width||!height||width>8192||height>8192||width*height>40000000)throw new GameError("Screenshot dimensions are too large or invalid.",415);
       return "image/jpeg";
     }
     pos+=length;
   }
 }
 if(bytes.length>=30&&ascii(bytes,0,"RIFF")&&ascii(bytes,8,"WEBP")&&v.getUint32(4,true)+8===bytes.length){
   // WebP canvas / frame dimensions; disallow animated WebP to keep review simple.
   let width=0,height=0;
   if(ascii(bytes,12,"VP8X")&&v.getUint32(16,true)===10&&!(bytes[20]&2)){
     width=1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16);height=1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16);
   }else if(ascii(bytes,12,"VP8L")&&bytes[20]===47){width=1+(bytes[21]|((bytes[22]&63)<<8));height=1+((bytes[22]>>6)|(bytes[23]<<2)|((bytes[24]&15)<<10));}
   else if(ascii(bytes,12,"VP8 ")&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42){width=v.getUint16(26,true)&16383;height=v.getUint16(28,true)&16383;}
   if(width&&height&&width<=8192&&height<=8192&&width*height<=40000000)return "image/webp";
 }
 throw new GameError("File must be a valid static PNG, JPEG or WebP screenshot.",415);
}
export function imageToBase64(bytes){
 // Chunked conversion avoids JS argument limits for multi-megabyte uploads.
 let binary="";
 for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
 return btoa(binary);
}
export function base64ToImage(value){
 if(typeof value!=="string"||value.length>4200000)throw new GameError("Proof image unavailable.",404);
 let data;try{data=Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{throw new GameError("Proof image unavailable.",404);}
 const mime=inspectImage(data);
 return {data,mime};
}
export async function readEvidenceForm(request){
 const type=request.headers.get("Content-Type")||"";
 if(!type.toLowerCase().startsWith("multipart/form-data;"))throw new GameError("Send evidence as a multipart upload.",415);
 const stated=Number(request.headers.get("Content-Length")||0);
 if(stated>MAX_REQUEST_BYTES)throw new GameError("Proof upload exceeds 3 MiB.",413);
 const reader=request.body?.getReader();if(!reader)throw new GameError("Missing proof upload.");
 let count=0;const chunks=[];
 while(true){
   const {done,value}=await reader.read();if(done)break;
   count+=value.byteLength;if(count>MAX_REQUEST_BYTES){await reader.cancel();throw new GameError("Proof upload exceeds 3 MiB.",413);}
   chunks.push(value);
 }
 let form;
 try{form=await new Response(new Blob(chunks),{headers:{"Content-Type":type}}).formData();}
 catch{throw new GameError("Invalid proof upload.");}
 const fields={};
 for(const key of ["id","instanceId","captureAt","proofUrl","notes","testMode","quantity"]){
   const entries=form.getAll(key);
   if(entries.length>1||entries.some(x=>typeof x!=="string"))throw new GameError("Invalid evidence field.");
   fields[key]=entries[0]||"";
 }
 if(fields.notes.length>800||fields.proofUrl.length>1500||fields.captureAt.length>80)throw new GameError("Evidence text is too long.");
 const files=form.getAll("image");if(files.length>1)throw new GameError("Upload one screenshot per submission.");
 const file=files[0];let image=null,mime=null;
 if(file!==undefined){
   if(typeof file==="string"||typeof file.arrayBuffer!=="function"||!file.size)throw new GameError("Choose a screenshot file.");
   if(file.size>MAX_IMAGE_BYTES)throw new GameError("Screenshot exceeds 3 MiB.",413);
   const bytes=new Uint8Array(await file.arrayBuffer());mime=inspectImage(bytes);image=imageToBase64(bytes);
 }
 if(!image&&!fields.proofUrl.trim())throw new GameError("Upload a screenshot or provide an HTTPS proof link.");
 if(image&&fields.proofUrl.trim())throw new GameError("Submit the screenshot or link separately so each can be reviewed.");
 return {fields,image,mime};
}
