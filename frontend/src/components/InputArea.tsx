import { useRef, useState, useEffect } from "react";
import { uploadFile } from "../api";
import { ImagePlus, Send, X } from "lucide-react";

interface ImageEntry {
  file: File;
  preview: string;
  path?: string;
}

interface Props {
  onSubmit: (data: { text: string; imagePaths: string[]; isVideo: boolean; numFrames: number }) => void;
  running: boolean;
}

export function InputArea({ onSubmit, running }: Props) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ImageEntry[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = (e: CustomEvent) => {
      setText(e.detail);
      inputRef.current?.focus();
    };
    window.addEventListener("set-chat-input", handler as EventListener);
    return () => {
      window.removeEventListener("set-chat-input", handler as EventListener);
      files.forEach((f) => URL.revokeObjectURL(f.preview));
    };
  }, []);

  const handleFiles = async (newFiles: FileList | null) => {
    if (!newFiles || running) return;
    const entries: ImageEntry[] = Array.from(newFiles).map((f) => ({
      file: f,
      preview: URL.createObjectURL(f),
    }));
    setFiles((prev) => [...prev, ...entries]);
  };

  const removeFile = (index: number) => {
    setFiles((prev) => {
      const removed = prev[index];
      if (removed) URL.revokeObjectURL(removed.preview);
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleSubmit = async () => {
    if ((!text.trim() && files.length === 0) || running) return;

    const paths: string[] = [];
    for (const entry of files) {
      if (entry.path) {
        paths.push(entry.path);
      } else {
        try {
          const res = await uploadFile(entry.file);
          paths.push(res.path);
        } catch { console.error("Upload failed"); }
      }
    }

    onSubmit({
      text: text.trim(),
      imagePaths: paths,
      isVideo: files.some((f) => /\.(mp4|mov|avi|mkv|webm)$/i.test(f.file.name)),
      numFrames: 8,
    });

    setText("");
    files.forEach((f) => URL.revokeObjectURL(f.preview));
    setFiles([]);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const canSubmit = text.trim().length > 0 || files.length > 0;

  return (
    <div className="flex-shrink-0 bg-zinc-900 border-t border-zinc-800 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
      {files.length > 0 && (
        <div className="flex gap-2 pb-2 flex-wrap">
          {files.map((f, i) => (
            <div key={i} className="relative w-12 h-12 rounded-lg overflow-hidden border border-zinc-700 group">
              <img src={f.preview} alt="" className="w-full h-full object-cover" />
              <button
                onClick={() => removeFile(i)}
                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <X size={10} className="text-white" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 items-end">
        <div className="flex-1 flex items-end gap-1.5 bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 focus-within:border-blue-500 focus-within:shadow-[0_0_0_2px_rgba(59,130,246,0.15)] transition-all">
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={running}
            className="relative flex items-center justify-center w-8 h-8 rounded-lg text-zinc-400 hover:text-blue-400 hover:bg-zinc-800 disabled:opacity-30 transition-colors flex-shrink-0"
            title="Attach images or video (multiple allowed)"
          >
            <ImagePlus size={18} />
            {files.length > 1 && (
              <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-blue-500 text-white text-[8px] font-semibold flex items-center justify-center">
                {files.length}
              </span>
            )}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a spatial reasoning question... (upload multiple images for comparison)"
            disabled={running}
            className="flex-1 bg-transparent border-none text-sm text-zinc-100 placeholder-zinc-500 outline-none resize-none py-1.5 px-1 font-sans leading-relaxed max-h-[120px]"
          />
        </div>

        <button
          onClick={handleSubmit}
          disabled={!canSubmit || running}
          className="flex items-center justify-center w-10 h-10 rounded-xl bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-30 disabled:cursor-not-allowed transition-all flex-shrink-0"
        >
          {running ? (
            <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
          ) : (
            <Send size={16} />
          )}
        </button>
      </div>
    </div>
  );
}
