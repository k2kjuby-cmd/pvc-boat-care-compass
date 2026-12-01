import { parseBody } from '@/lib/blog';
import { Illustrative } from './ArticleCard';
export function ArticleBody({ body }: { body: string }) {
  return <article className="max-w-3xl space-y-5">{parseBody(body).map((b, i) => b.t === 'h2' ? <h2 key={i} className="pt-4 text-2xl uppercase">{b.text}</h2> : b.t === 'h3' ? <h3 key={i} className="pt-2 text-xl">{b.text}</h3> : b.t === 'p' ? <p key={i} className="whitespace-pre-line text-muted-foreground">{b.text}</p> : <figure key={i}><img src={b.url} alt={b.caption} loading="lazy" className="w-full rounded-2xl" /><figcaption className="mt-2 text-sm text-muted-foreground">{b.caption}{b.illustrative && <span className="ml-2"><Illustrative /></span>}</figcaption></figure>)}</article>;
}
