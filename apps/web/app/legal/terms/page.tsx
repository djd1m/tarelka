import type { Metadata } from 'next';
import document from '../documents/public-offer.json';
import { LegalDocument, type LegalDocumentData } from '../legal-document';

export const metadata: Metadata = {
  title: 'Публичная оферта — Тарелка',
  description: 'Публичная оферта сервиса «Тарелка».',
};

export default function TermsPage() {
  return <LegalDocument document={document as LegalDocumentData} />;
}
