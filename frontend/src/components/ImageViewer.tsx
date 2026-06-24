import { useState } from "react";
import { ImageOff, Layers } from "lucide-react";

interface ImageData {
  label: string;
  b64: string;
  isLegend?: boolean;
  classNames?: string[];
}

interface Props {
  images: ImageData[];
}

export function ImageViewer({ images }: Props) {
  if (!images.length) return null;

  const regularImgs = images.filter((img) => !img.isLegend);
  const legendImgs = images.filter((img) => img.isLegend);

  return (
    <div className="flex flex-wrap gap-3 mt-2">
      {regularImgs.map((img, i) =>
        /^overlay/i.test(img.label) ? (
          <OverlayCard key={i} image={img} legends={legendImgs} />
        ) : (
          <SimpleCard key={i} image={img} />
        ),
      )}
      {regularImgs.length === 0 && legendImgs.length > 0 && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden">
          {legendImgs.map((img, i) => (
            <div key={i}>
              <img
                src={`data:image/png;base64,${img.b64}`}
                alt={img.label}
                className="block max-w-full h-auto"
              />
              <div className="px-2.5 py-1.5 text-[10px] text-zinc-500 border-t border-zinc-800">
                {img.label}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SimpleCard({ image }: { image: ImageData }) {
  const [error, setError] = useState(false);

  if (error) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden max-w-[220px]">
        <div className="flex items-center justify-center gap-2 h-20 text-zinc-500 text-[11px]">
          <ImageOff size={16} /> Failed to load
        </div>
        <div className="px-2.5 py-1.5 text-[10px] text-zinc-500 border-t border-zinc-800">
          {image.label}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden max-w-[220px]">
      <img
        src={`data:image/png;base64,${image.b64}`}
        alt={image.label}
        className="block max-w-full h-auto"
        onError={() => setError(true)}
      />
      <div className="px-2.5 py-1.5 text-[10px] text-zinc-500 border-t border-zinc-800">
        {image.label}
      </div>
    </div>
  );
}

function OverlayCard({
  image,
  legends,
}: {
  image: ImageData;
  legends: ImageData[];
}) {
  const [alpha, setAlpha] = useState(1);

  if (!image.b64) {
    return (
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden max-w-[320px]">
        <div className="flex items-center justify-center gap-2 h-20 text-zinc-500 text-[11px]">
          <Layers size={16} /> No overlay data
        </div>
        <div className="px-2.5 py-1.5 text-[10px] text-zinc-500 border-t border-zinc-800">
          {image.label}
        </div>
      </div>
    );
  }

  const src = `data:image/png;base64,${image.b64}`;

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden max-w-[320px]">
      <div className="bg-checkerboard flex items-center justify-center min-h-[60px]">
        <img
          src={src}
          alt={image.label}
          className="block max-w-full h-auto"
          style={{ opacity: alpha }}
        />
      </div>
      <div className="px-2.5 py-1.5 text-[10px] text-zinc-500 border-t border-zinc-800 flex items-center justify-between gap-1.5">
        <span className="truncate">{image.label}</span>
        <span className="flex items-center gap-1.5 flex-shrink-0">
          <span className="text-blue-400 font-semibold text-[10px] min-w-[2.2em] text-right">
            {Math.round(alpha * 100)}%
          </span>
          <input
            type="range"
            className="w-12 h-3"
            min="0.1"
            max="1"
            step="0.05"
            value={alpha}
            onChange={(e) => setAlpha(parseFloat(e.target.value))}
          />
        </span>
      </div>
      {legends.length > 0 && (
        <div className="border-t border-zinc-800 p-1.5 flex flex-col gap-1">
          {legends.map((leg, i) => (
            <img
              key={i}
              src={`data:image/png;base64,${leg.b64}`}
              alt={leg.label}
              className="block max-w-full h-auto rounded"
            />
          ))}
        </div>
      )}
    </div>
  );
}
