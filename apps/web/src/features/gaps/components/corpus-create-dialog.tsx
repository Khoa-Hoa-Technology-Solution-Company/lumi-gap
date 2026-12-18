import { useState } from "react";
import type { LiteratureCorpus } from "@trend/shared-types";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateLiteratureCorpus } from "@/features/literature/hooks/use-literature";

export function CorpusCreateDialog({ onCreated }: { onCreated: (corpus: LiteratureCorpus) => void }) {
  const create = useCreateLiteratureCorpus();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", topic: "", researchGoal: "", domain: "", keywords: "", population: "", intervention: "", comparison: "", outcome: "", context: "", searchStrategy: "" });
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const corpus = await create.mutateAsync({
        name: form.name,
        topic: form.topic,
        researchGoal: form.researchGoal || undefined,
        domain: form.domain || undefined,
        keywords: form.keywords.split(",").map((value) => value.trim()).filter(Boolean),
        picoc: { population: form.population || undefined, intervention: form.intervention || undefined, comparison: form.comparison || undefined, outcome: form.outcome || undefined, context: form.context || undefined },
        searchStrategy: form.searchStrategy || undefined,
      });
      toast.success("Literature corpus created");
      setOpen(false);
      onCreated(corpus);
    } catch {
      toast.error("Could not create the literature corpus");
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus className="mr-2 h-4 w-4" />New corpus</Button></DialogTrigger>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Define research scope</DialogTitle><DialogDescription>Create a traceable corpus before proposing a research gap.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="corpus-name">Corpus name</Label><Input id="corpus-name" value={form.name} onChange={(event) => update("name", event.target.value)} minLength={3} required /></div>
            <div className="space-y-2"><Label htmlFor="corpus-domain">Domain</Label><Input id="corpus-domain" value={form.domain} onChange={(event) => update("domain", event.target.value)} /></div>
          </div>
          <div className="space-y-2"><Label htmlFor="corpus-topic">Research topic</Label><Input id="corpus-topic" value={form.topic} onChange={(event) => update("topic", event.target.value)} minLength={3} required /></div>
          <div className="space-y-2"><Label htmlFor="corpus-goal">Research goal</Label><textarea id="corpus-goal" value={form.researchGoal} onChange={(event) => update("researchGoal", event.target.value)} className="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm" /></div>
          <div className="space-y-2"><Label htmlFor="corpus-keywords">Keywords</Label><Input id="corpus-keywords" value={form.keywords} onChange={(event) => update("keywords", event.target.value)} placeholder="requirements engineering, LLM, industrial study" /></div>
          <fieldset className="space-y-3 rounded-xl border p-4"><legend className="px-1 text-sm font-semibold">PICOC scope</legend><div className="grid gap-3 sm:grid-cols-2">{(["population", "intervention", "comparison", "outcome", "context"] as const).map((key) => <div key={key} className="space-y-1.5"><Label htmlFor={`picoc-${key}`} className="capitalize">{key}</Label><Input id={`picoc-${key}`} value={form[key]} onChange={(event) => update(key, event.target.value)} /></div>)}</div></fieldset>
          <div className="space-y-2"><Label htmlFor="search-strategy">Search strategy</Label><textarea id="search-strategy" value={form.searchStrategy} onChange={(event) => update("searchStrategy", event.target.value)} className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="Databases, query string, years, inclusion and exclusion criteria" /></div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={create.isPending}>{create.isPending ? "Creating..." : "Create corpus"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
