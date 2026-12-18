/**
 * Fixed, decorative page ground: #F6F8FA with three faint, heavily blurred
 * colour fields (teal, sky, sand) behind the content so the gray reads softer.
 * Flat colours only, no gradients; hidden when the user asks for less
 * transparency. Rendered once at the app root.
 */
export function MistBackground() {
  return (
    <div className="lumi-mist" aria-hidden="true">
      <span className="lumi-mist-blob lumi-mist-blob--1" />
      <span className="lumi-mist-blob lumi-mist-blob--2" />
      <span className="lumi-mist-blob lumi-mist-blob--3" />
    </div>
  );
}
