import type { GetServerSideProps } from 'next';
import { ConfirmationScreen } from '../../app/auth/confirmation-screen';
export const getServerSideProps:GetServerSideProps=async({res})=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');return {props:{}};
};
export default function ConfirmRegistrationPage(){return <ConfirmationScreen registration/>;}
