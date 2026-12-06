import type { ReactNode } from "react";
import { PageHead } from "./SiteLayout";

export function LegalPage({ crumb, title, children }: { crumb: string; title: string; children: ReactNode }) {
  return (
    <>
      <PageHead crumb={crumb} title={title}>Template text for counsel review. It is not legal advice.</PageHead>
      <article className="mx-auto max-w-3xl space-y-6 px-5 py-12 leading-relaxed [&_h2]:mb-2 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-bold [&_ul]:list-disc [&_ul]:pl-6">
        {children}
      </article>
    </>
  );
}

export const legalHead = (title: string, description: string, path: string) => ({
  meta: [
    { title: `${title} — Omicoin` }, { name: "description", content: description },
    { property: "og:title", content: `${title} — Omicoin` }, { property: "og:description", content: description }, { property: "og:type", content: "article" },
    { name: "twitter:card", content: "summary" },
  ],
  links: [{ rel: "canonical", href: path }],
});
