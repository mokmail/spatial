interface Props { images: { label: string; b64: string }[]; }
export function ImageViewer({ images }: Props) {
  if (!images.length) return null;
  return (
    <div>
      {images.map((img, i) => (
        <div key={i}>
          <div className="label">{img.label}</div>
          <img className="show-img" src={`data:image/png;base64,${img.b64}`} alt={img.label} />
        </div>
      ))}
    </div>
  );
}