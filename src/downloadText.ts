import { androidExport } from './androidBridge';

export function downloadText(name: string, body: string, type: string) {
  if (androidExport(name, body, type)) return;
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
