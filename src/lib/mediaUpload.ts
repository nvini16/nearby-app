import * as FileSystem from "expo-file-system/legacy";
import { supabase } from "./supabase";

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = globalThis.atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

export async function uploadImageToStorage(params: {
  uri: string;
  bucket: string;
  filePath: string;
  upsert?: boolean;
}): Promise<string> {
  const base64 = await FileSystem.readAsStringAsync(params.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = base64ToUint8Array(base64);

  if (bytes.byteLength < 100) {
    throw new Error("Arquivo de imagem inválido ou vazio.");
  }

  const { error } = await supabase.storage
    .from(params.bucket)
    .upload(params.filePath, bytes, {
      contentType: "image/jpeg",
      upsert: params.upsert ?? false,
    });

  if (error) {
    throw new Error(`Falha no upload: ${error.message}`);
  }

  const { data } = supabase.storage
    .from(params.bucket)
    .getPublicUrl(params.filePath);

  if (!data?.publicUrl) {
    throw new Error("Não foi possível gerar a URL pública da imagem.");
  }

  // Evita cache antigo ao sobrescrever avatar
  return params.upsert ? `${data.publicUrl}?v=${Date.now()}` : data.publicUrl;
}