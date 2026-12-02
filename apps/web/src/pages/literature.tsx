import { ResearchComposer } from "@/features/home/components/research-composer";
import { HomeSearchResults } from "@/features/home/components/home-search-results";
import { useAuthStore } from "@/stores/auth-store";
import "@/features/home/home.css";

export function LiteraturePage() {
  const authenticated = useAuthStore((state) => Boolean(state.tokens?.accessToken));

  return <div className="research-home mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-7" data-no-i18n>
    <HomeSearchResults composer={<ResearchComposer id="literature-search" canRerank={authenticated} />} />
  </div>;
}
