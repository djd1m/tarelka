import Document, { Head, Html, Main, NextScript, type DocumentContext } from 'next/document';
import { EMAIL_PROOF_BOOTSTRAP } from '../app/auth/confirmation-path';

/** These two SSR pages use a document head whose synchronous bootstrap precedes Next's scripts. */
export default class ConfirmationDocument extends Document<{nonce:string}> {
  static override async getInitialProps(context:DocumentContext){
    const props=await Document.getInitialProps(context);
    const nonce=context.req?.headers['x-nonce'];
    return {...props,nonce:typeof nonce==='string'?nonce:''};
  }
  override render(){return <Html lang="ru"><Head nonce={this.props.nonce}>
    <script nonce={this.props.nonce} dangerouslySetInnerHTML={{__html:EMAIL_PROOF_BOOTSTRAP}}/>
  </Head><body><Main/><NextScript nonce={this.props.nonce}/></body></Html>;}
}
