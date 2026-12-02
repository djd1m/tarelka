import type { Metadata } from 'next';
import document from '../documents/privacy-policy.json';
import { LegalDocument, type LegalDocumentData } from '../legal-document';

export const metadata: Metadata = {
  title: 'Политика конфиденциальности — Тарелка',
  description: 'Политика конфиденциальности сервиса «Тарелка».',
};

export default function PrivacyPage() {
  return <LegalDocument document={document as LegalDocumentData} />;
}
