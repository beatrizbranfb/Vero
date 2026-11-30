/**
 * Entrar com digital ou rosto (RF02 / US31), pelo padrão WebAuthn (passkeys).
 *
 * Quem confere a digital é o próprio celular: o Vero nunca recebe a digital nem o
 * rosto, só a chave pública do aparelho (RNF05). O PIN continua valendo sempre.
 *
 * Rotas da API: /api/v1/auth/webauthn/registro/opcoes, /registro, /login/opcoes,
 * /login e DELETE /api/v1/auth/webauthn/{id} (desativar, #203).
 */

import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnError,
} from '@simplewebauthn/browser';
import { extrairDigitos } from '../utils/telefone';
import { ErroApi, requisicao, salvarToken } from './api';

/** Este aparelho já tem a digital ativada (mostra o botão na tela de Entrar). */
const CHAVE_ATIVA = 'vero_biometria_ativa';
/** Celular de quem ativou a digital neste aparelho (a API entra pelo celular). */
const CHAVE_TELEFONE = 'vero_biometria_telefone';
/** Id da chave criada neste aparelho, para desativar só ela depois (#203). */
const CHAVE_CREDENCIAL = 'vero_biometria_credencial';
/** Já perguntamos a este celular, neste aparelho, se quer usar a digital. */
const PREFIXO_PERGUNTADA = 'vero_biometria_perguntada';

export interface ResultadoBiometria {
  /** A pessoa já está dentro do Vero. */
  entrou: boolean;
  mensagem: string;
}

const lerLocal = (chave: string): string | null => {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
};

const gravarLocal = (chave: string, valor: string): void => {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // Navegador sem armazenamento: só deixa de lembrar
  }
};

const apagarLocal = (chave: string): void => {
  try {
    localStorage.removeItem(chave);
  } catch {
    // Navegador sem armazenamento: não há o que apagar
  }
};

/** A API guarda o celular com o 55 do Brasil; a tela usa só DDD e número. */
const celularSemPais = (telefone: string): string => {
  const digitos = extrairDigitos(telefone);
  return digitos.length > 11 && digitos.startsWith('55')
    ? digitos.slice(2)
    : digitos;
};

/** O aparelho tem leitor de digital ou de rosto que o navegador consegue usar. */
export const biometriaDisponivel = async (): Promise<boolean> => {
  if (!browserSupportsWebAuthn()) return false;
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
};

export const biometriaAtivaNesteAparelho = (): boolean =>
  lerLocal(CHAVE_ATIVA) === 'true';

/** Celular de quem ativou a digital neste aparelho, já formatável. */
export const telefoneDaBiometria = (): string | null =>
  lerLocal(CHAVE_TELEFONE);

const chavePerguntada = (telefone: string): string =>
  `${PREFIXO_PERGUNTADA}:${extrairDigitos(telefone)}`;

export const jaPerguntouBiometria = (telefone: string): boolean =>
  lerLocal(chavePerguntada(telefone)) === 'true';

export const marcarBiometriaPerguntada = (telefone: string): void =>
  gravarLocal(chavePerguntada(telefone), 'true');

/**
 * Cria a chave no aparelho (pede a digital) e guarda a chave pública no Vero.
 * Sem o celular (ativando pela tela Minha conta), usa o que a API devolve.
 */
export const ativarBiometria = async (telefone?: string): Promise<string> => {
  const opcoes = await requisicao<Parameters<typeof startRegistration>[0]>(
    '/api/v1/auth/webauthn/registro/opcoes',
    { method: 'POST' }
  );
  const credencial = await startRegistration(opcoes);
  const resposta = await requisicao<{
    mensagem: string;
    id_credencial?: string | null;
    telefone?: string | null;
  }>('/api/v1/auth/webauthn/registro', {
    method: 'POST',
    body: JSON.stringify({ credencial }),
  });

  gravarLocal(CHAVE_ATIVA, 'true');
  gravarLocal(CHAVE_CREDENCIAL, resposta.id_credencial || credencial.id);
  const celular = telefone || resposta.telefone;
  if (celular) gravarLocal(CHAVE_TELEFONE, celularSemPais(celular));
  return resposta.mensagem;
};

/**
 * Desativa a digital neste aparelho (#203): apaga a chave deste aparelho no Vero e
 * o botão some da tela de Entrar. O PIN continua valendo.
 */
export const desativarBiometria = async (): Promise<string> => {
  const idCredencial = lerLocal(CHAVE_CREDENCIAL);
  if (idCredencial) {
    try {
      await requisicao<void>(
        `/api/v1/auth/webauthn/${encodeURIComponent(idCredencial)}`,
        { method: 'DELETE' }
      );
    } catch (erro) {
      // 404: a chave já não estava no Vero; segue desativando aqui
      if (!(erro instanceof ErroApi && erro.status === 404)) throw erro;
    }
  }
  apagarLocal(CHAVE_ATIVA);
  apagarLocal(CHAVE_CREDENCIAL);
  apagarLocal(CHAVE_TELEFONE);
  return 'A digital foi desativada neste aparelho. Para entrar, use o seu PIN.';
};

export const entrarComBiometria = async (
  telefone?: string
): Promise<ResultadoBiometria> => {
  const digitos = telefone
    ? extrairDigitos(telefone)
    : (telefoneDaBiometria() ?? '');
  if (!digitos) {
    throw new ErroApi(400, 'Digite seu celular para entrar com a digital.');
  }

  const opcoes = await requisicao<Parameters<typeof startAuthentication>[0]>(
    '/api/v1/auth/webauthn/login/opcoes',
    { method: 'POST', body: JSON.stringify({ usuario_telefone: digitos }) }
  );
  const credencial = await startAuthentication(opcoes);
  const { access_token } = await requisicao<{ access_token: string }>(
    '/api/v1/auth/webauthn/login',
    {
      method: 'POST',
      body: JSON.stringify({ usuario_telefone: digitos, credencial }),
    }
  );

  salvarToken(access_token);
  return { entrou: true, mensagem: 'Pronto, você entrou com sua digital.' };
};

/**
 * Mensagem simples para os erros do próprio aparelho (RNF02). Erros da API já
 * chegam com o texto pronto e não passam por aqui.
 */
export const mensagemErroBiometria = (erro: unknown): string => {
  const nome = erro instanceof Error ? erro.name : '';
  const codigo = erro instanceof WebAuthnError ? erro.code : '';
  if (
    codigo === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' ||
    nome === 'InvalidStateError'
  ) {
    return 'A digital já está ativada neste aparelho.';
  }
  if (nome === 'NotAllowedError' || codigo === 'ERROR_CEREMONY_ABORTED') {
    return 'A digital não foi confirmada. Tente de novo ou entre com o PIN.';
  }
  if (nome === 'SecurityError') {
    return 'Este endereço do Vero não permite usar a digital. Entre com o PIN.';
  }
  return 'Não foi possível usar a digital agora. Entre com o PIN.';
};
