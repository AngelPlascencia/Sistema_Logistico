/** Decode Tesseract's local image output without fetch, API adapters or a connection. */
export async function decodeOcrImage(source:string):Promise<ImageBitmap>{
 const header=/^data:(image\/(?:png|jpeg|webp|bmp));base64,/i.exec(source);
 if(!header)throw new Error('La imagen corregida por el lector no tiene un formato válido.');
 let bytes:Uint8Array<ArrayBuffer>;
 try{bytes=Uint8Array.from(atob(source.slice(header[0].length)),value=>value.charCodeAt(0));}
 catch{throw new Error('La imagen corregida por el lector está incompleta.');}
 return createImageBitmap(new Blob([bytes],{type:header[1]}));
}
