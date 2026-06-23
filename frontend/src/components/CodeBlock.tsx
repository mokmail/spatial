interface Props { code: string; }
export function CodeBlock({ code }: Props) {
  return <pre className="code">{code}</pre>;
}