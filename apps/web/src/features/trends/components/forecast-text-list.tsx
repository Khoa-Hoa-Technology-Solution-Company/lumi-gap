/** Titled bullet list used by the forecast explanations and the field overview; renders nothing when empty. */
export function TextList({ title, items, language }: { title: string; items: string[]; language: string }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h5 className="text-xs font-medium text-foreground-2">{title}</h5>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-foreground-2" lang={language}>
        {items.map((item, index) => <li key={index}>{item}</li>)}
      </ul>
    </div>
  );
}
