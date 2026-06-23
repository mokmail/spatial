import { useRef, useState } from "react";
import { uploadFile } from "../api";

interface Props {
  question: string;
  setQuestion: (q: string) => void;
  uploadedPaths: string[];
  setUploadedPaths: (p: string[]) => void;
  numFrames: number;
  setNumFrames: (n: number) => void;
  isVideo: boolean;
  setIsVideo: (v: boolean) => void;
}

export function InputArea({
  question, setQuestion, uploadedPaths, setUploadedPaths,
  numFrames, setNumFrames, isVideo, setIsVideo,
}: Props) {
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    const paths: string[] = [];
    for (const f of Array.from(files)) {
      const res = await uploadFile(f);
      paths.push(res.path);
    }
    setUploadedPaths([...uploadedPaths, ...paths]);
    if (paths.some((p) => /\.(mp4|mov|avi|mkv|webm)$/i.test(p))) {
      setIsVideo(true);
    }
  };

  return (
    <div className="input-area">
      <div
        className={`dropzone${drag ? " drag" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handleFiles(e.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
      >
        <input
          ref={inputRef} type="file" multiple accept="image/*,video/*"
          style={{ display: "none" }}
          onChange={(e) => handleFiles(e.target.files)}
        />
        Drop images or video here, or click to upload
      </div>

      {isVideo && (
        <>
          <label className="label">Frame sample count: {numFrames}</label>
          <input
            type="range" min="1" max="64" value={numFrames}
            onChange={(e) => setNumFrames(parseInt(e.target.value))}
          />
        </>
      )}

      <label className="label">Question</label>
      <textarea
        rows={2} value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="Ask a spatial reasoning question…"
      />

      {uploadedPaths.length > 0 && (
        <div className="label">{uploadedPaths.length} file(s) uploaded</div>
      )}
    </div>
  );
}