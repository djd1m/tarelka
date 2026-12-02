type LegalBlock =
  | { readonly type: 'heading'; readonly level: 1 | 2; readonly text: string }
  | { readonly type: 'paragraph'; readonly text: string }
  | { readonly type: 'list'; readonly ordered: boolean; readonly items: readonly string[] };

export interface LegalDocumentData {
  readonly title: string;
  readonly downloadPath: string;
  readonly sourceSha256: string;
  readonly sourceParagraphCount: number;
  readonly blocks: readonly LegalBlock[];
}

export function LegalDocument({ document }: { readonly document: LegalDocumentData }) {
  return (
    <main className="legal-page">
      <nav className="legal-page__navigation" aria-label="Навигация по документу">
        <a href="/">На главную</a>
        <a href={document.downloadPath} download>Скачать документ (DOCX)</a>
      </nav>
      <article className="legal-document" aria-label={document.title}>
        {document.blocks.map((block, index) => {
          switch (block.type) {
            case 'heading':
              return block.level === 1
                ? <h1 key={index}>{block.text}</h1>
                : <h2 key={index}>{block.text}</h2>;
            case 'paragraph':
              return <p key={index}>{block.text}</p>;
            case 'list': {
              const List = block.ordered ? 'ol' : 'ul';
              return <List key={index}>{block.items.map((text, itemIndex) => <li key={itemIndex}>{text}</li>)}</List>;
            }
          }
        })}
      </article>
    </main>
  );
}
