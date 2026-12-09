import type { AppProps } from 'next/app';
import Head from 'next/head';
import '../app/globals.css';
import { SiteFooter } from '../app/legal/site-footer';
export default function ConfirmationApp({Component,pageProps}:AppProps){return <>
  <Head><title>Подтверждение почты — Тарелка</title><meta name="viewport" content="width=device-width, initial-scale=1"/></Head>
  <Component {...pageProps}/><SiteFooter/>
</>;}
