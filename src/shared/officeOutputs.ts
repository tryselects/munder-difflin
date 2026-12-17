export type OutputKind = 'video' | 'audio' | 'image' | 'text';
export interface OfficeOutput {
  id: string;
  relative: string;
  kind: OutputKind;
  modified: number;
  size: number;
}
export interface OutputList {
  files: OfficeOutput[];
  limited: boolean;
}
export function deliveryBrief(folder: string) {
  return (
    '\n\n[Studio delivery] Save any finished videos, audio, images or text documents under ' +
    JSON.stringify(folder) +
    ' in a subfolder named for the producing agent ID. When a conversation ID is available, group files under <agent ID>/<conversation ID>/v01/ and increment the version for revisions. Include the finished file path in your final reply. Pass this destination to collaborators. Keep previous versions.'
  );
}

export function chatText(text: string) {
  return text.split('\n\n[Studio delivery] Save any finished')[0];
}
