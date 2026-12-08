import { createFileRoute } from "@tanstack/react-router";
import { PageShell, StubNote } from "@/components/site/PageShell";
import { seo } from "@/lib/site";

export const Route = createFileRoute("/o-brende")({
  head: () => seo("О компании НеСдует — история, миссия, контакты", "О бренде НеСдует: средства для ремонта и ухода за ПВХ-лодками, чтобы выходить на реки и озёра без проблем. Доставка из Москвы.", "/o-brende", { title: "О НеСдует", description: "История бренда и цели" }),
  component: POBrende,
});

function POBrende() {
  void StubNote;
  return (
    <PageShell title="О нас" lead="Система ухода и защиты ПВХ-лодок." crumbs={[{ label: "О бренде" }]}>
      
    </PageShell>
  );
}
