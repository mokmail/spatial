import type { PredefinedPrompt } from "../types";
import {
  Search,
  LayoutGrid,
  Hash,
  MapPin,
  Type,
  Clapperboard,
  Ruler,
  TriangleAlert,
  Cuboid,
  Eye,
  Compass,
  Shapes,
  Layers,
  ArrowLeftRight,
  Scissors,
  Move,
  GitCompare,
  Images,
} from "lucide-react";

const ICON_MAP: Record<string, React.ReactNode> = {
  search: <Search size={14} />,
  layout: <LayoutGrid size={14} />,
  count: <Hash size={14} />,
  location: <MapPin size={14} />,
  text: <Type size={14} />,
  scene: <Clapperboard size={14} />,
  distance: <Ruler size={14} />,
  hazard: <TriangleAlert size={14} />,
  reconstruct: <Cuboid size={14} />,
  depth: <Eye size={14} />,
  navigate: <Compass size={14} />,
  geometry: <Shapes size={14} />,
  occlusion: <Layers size={14} />,
  compare: <ArrowLeftRight size={14} />,
  segment: <Scissors size={14} />,
  motion: <Move size={14} />,
  diff: <GitCompare size={14} />,
  multi: <Images size={14} />,
};

const PROMPTS: PredefinedPrompt[] = [
  { icon: "search", label: "Objects", text: "What objects are visible in this image?" },
  { icon: "layout", label: "Layout", text: "Describe the spatial layout and arrangement of objects" },
  { icon: "count", label: "Count", text: "Count and list specific objects in the scene" },
  { icon: "location", label: "Positions", text: "What are the relative positions of objects?" },
  { icon: "text", label: "Text", text: "Describe any text visible in this image" },
  { icon: "scene", label: "Scene", text: "What's happening in this scene?" },
  { icon: "distance", label: "Distances", text: "Estimate distances between key objects" },
  { icon: "hazard", label: "Hazards", text: "Identify potential hazards or safety issues" },
  { icon: "reconstruct", label: "3D Layout", text: "Reconstruct the 3D spatial layout and generate a bird's-eye view of the scene" },
  { icon: "depth", label: "Depth", text: "Analyze depth relationships — which objects are closer and which are farther away" },
  { icon: "geometry", label: "Geometry", text: "Describe the shapes, sizes, and orientations of key objects in the scene" },
  { icon: "occlusion", label: "Occlusion", text: "Identify which objects are occluding or blocking others from view" },
  { icon: "compare", label: "Compare", text: "Compare objects by size, position, or other spatial attributes" },
  { icon: "segment", label: "Segment", text: "Segment and highlight specific object classes in the scene" },
  { icon: "navigate", label: "Navigate", text: "Plan a path from one object or region to another, avoiding obstacles" },
  { icon: "motion", label: "Motion", text: "Analyze motion direction and movement patterns across video frames" },
  { icon: "diff", label: "Compare", text: "Compare the two uploaded images — identify differences and similarities in objects and layout" },
  { icon: "multi", label: "Multi-view", text: "Analyze all uploaded images together and describe how the scene or objects change across views" },
];

interface Props {
  onSelect: (text: string) => void;
}

export function PredefinedPrompts({ onSelect }: Props) {
  return (
    <div className="flex-shrink-0 flex gap-2 px-4 pb-0 pt-2 overflow-x-auto scrollbar-hidden">
      {PROMPTS.map((p, i) => (
        <button
          key={i}
          onClick={() => onSelect(p.text)}
          className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-zinc-900 border border-zinc-800 rounded-full text-[11px] text-zinc-400 whitespace-nowrap hover:bg-zinc-800 hover:border-zinc-600 hover:text-zinc-200 transition-colors"
        >
          <span className="text-blue-400">{ICON_MAP[p.icon] ?? p.icon}</span>
          <span>{p.label}</span>
        </button>
      ))}
    </div>
  );
}
