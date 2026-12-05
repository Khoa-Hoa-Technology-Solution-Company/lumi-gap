export function RevisionResponseText({ text }: { text: string }) {
  return text.split(/(\bhttps?:\/\/[^\s<>"']+)/gi).map((part, index) => {
    if (index % 2 === 0) return part;
    const address = part.replace(/[.,;!?]+$/, "");
    const url = URL.canParse(address) ? new URL(address) : undefined;
    if (!url || !["https:", "http:"].includes(url.protocol)) return part;
    return (
      <span key={index}>
        <a href={url.href} className="break-all text-primary underline" target="_blank" rel="noopener noreferrer">
          {address}
        </a>
        {part.slice(address.length)}
      </span>
    );
  });
}
