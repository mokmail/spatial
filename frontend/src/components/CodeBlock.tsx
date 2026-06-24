interface Props { code: string; }
export function CodeBlock({ code }: Props) {
  return (
    <pre className="bg-zinc-950 border border-zinc-800 rounded-md p-2.5 mt-1 font-mono text-[11px] leading-relaxed text-zinc-300 overflow-x-auto whitespace-pre-wrap break-words">
      {code}
    </pre>
  );
}
