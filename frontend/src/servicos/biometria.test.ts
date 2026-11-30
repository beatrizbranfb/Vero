import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  startAuthentication,
  startRegistration,
  WebAuthnError,
} from '@simplewebauthn/browser';
import { ErroApi, requisicao, salvarToken } from './api';
import {
  ativarBiometria,
  biometriaAtivaNesteAparelho,
  desativarBiometria,
  entrarComBiometria,
  jaPerguntouBiometria,
  marcarBiometriaPerguntada,
  mensagemErroBiometria,
  telefoneDaBiometria,
} from './biometria';

vi.mock('@simplewebauthn/browser', async (original) => ({
  ...(await original<typeof import('@simplewebauthn/browser')>()),
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
}));

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  requisicao: vi.fn(),
  salvarToken: vi.fn(),
}));

const erroComNome = (name: string): Error => {
  const erro = new Error(name);
  erro.name = name;
  return erro;
};

/** Corpo JSON enviado na chamada n da API. */
const corpoEnviado = (n: number): unknown =>
  JSON.parse(vi.mocked(requisicao).mock.calls[n][1]?.body as string);

describe('serviço de biometria (RF02)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('começa sem a digital ativada neste aparelho', () => {
    expect(biometriaAtivaNesteAparelho()).toBe(false);
    expect(telefoneDaBiometria()).toBeNull();
  });

  it('lembra por celular que já perguntou sobre a digital', () => {
    marcarBiometriaPerguntada('(61) 98888-7777');
    expect(jaPerguntouBiometria('61988887777')).toBe(true);

    // Outra pessoa no mesmo aparelho ainda recebe a pergunta
    expect(jaPerguntouBiometria('(61) 97777-6666')).toBe(false);
  });

  it('ativa a digital com as opções geradas pelo servidor', async () => {
    const opcoes = {
      challenge: 'desafio-do-servidor',
      rp: { id: 'localhost' },
    };
    const credencial = {
      id: 'cred-123',
      rawId: 'cred-123',
      type: 'public-key',
    };
    vi.mocked(requisicao).mockResolvedValueOnce(opcoes).mockResolvedValueOnce({
      mensagem: 'Pronto! Da próxima vez, você pode entrar com sua digital.',
    });
    vi.mocked(startRegistration).mockResolvedValue(credencial as never);

    await expect(ativarBiometria('(61) 98888-7777')).resolves.toMatch(
      /pronto!/i
    );

    expect(vi.mocked(requisicao).mock.calls[0][0]).toBe(
      '/api/v1/auth/webauthn/registro/opcoes'
    );
    expect(startRegistration).toHaveBeenCalledWith(opcoes);
    expect(vi.mocked(requisicao).mock.calls[1][0]).toBe(
      '/api/v1/auth/webauthn/registro'
    );
    expect(corpoEnviado(1)).toEqual({ credencial });
    expect(biometriaAtivaNesteAparelho()).toBe(true);
    expect(telefoneDaBiometria()).toBe('61988887777');
  });

  it('não marca a digital como ativa se o servidor recusar o registro', async () => {
    vi.mocked(requisicao)
      .mockResolvedValueOnce({ challenge: 'desafio' })
      .mockRejectedValueOnce(
        new ErroApi(400, 'Não foi possível confirmar a digital.')
      );
    vi.mocked(startRegistration).mockResolvedValue({ id: 'cred' } as never);

    await expect(ativarBiometria('61988887777')).rejects.toThrow(
      /não foi possível confirmar/i
    );
    expect(biometriaAtivaNesteAparelho()).toBe(false);
  });

  it('entra com a digital e guarda o token entregue pela API', async () => {
    localStorage.setItem('vero_biometria_telefone', '61988887777');
    const opcoes = { challenge: 'desafio-do-servidor', rpId: 'localhost' };
    const credencial = {
      id: 'cred-123',
      rawId: 'cred-123',
      type: 'public-key',
    };
    vi.mocked(requisicao)
      .mockResolvedValueOnce(opcoes)
      .mockResolvedValueOnce({ access_token: 'token-novo' });
    vi.mocked(startAuthentication).mockResolvedValue(credencial as never);

    const resultado = await entrarComBiometria();

    expect(resultado.entrou).toBe(true);
    expect(vi.mocked(requisicao).mock.calls[0][0]).toBe(
      '/api/v1/auth/webauthn/login/opcoes'
    );
    expect(corpoEnviado(0)).toEqual({ usuario_telefone: '61988887777' });
    expect(startAuthentication).toHaveBeenCalledWith(opcoes);
    expect(vi.mocked(requisicao).mock.calls[1][0]).toBe(
      '/api/v1/auth/webauthn/login'
    );
    expect(corpoEnviado(1)).toEqual({
      usuario_telefone: '61988887777',
      credencial,
    });
    expect(salvarToken).toHaveBeenCalledWith('token-novo');
  });

  it('não guarda token quando a API recusa a digital', async () => {
    vi.mocked(requisicao)
      .mockResolvedValueOnce({ challenge: 'desafio' })
      .mockRejectedValueOnce(
        new ErroApi(401, 'Não foi possível confirmar a digital.')
      );
    vi.mocked(startAuthentication).mockResolvedValue({ id: 'cred' } as never);

    await expect(entrarComBiometria('61988887777')).rejects.toThrow(
      /não foi possível confirmar/i
    );
    expect(salvarToken).not.toHaveBeenCalled();
  });

  it('pede o celular quando não sabe de quem é a digital', async () => {
    await expect(entrarComBiometria()).rejects.toThrow(/celular/);
    expect(requisicao).not.toHaveBeenCalled();
  });

  it('explica em palavras simples quando a pessoa cancela', () => {
    expect(mensagemErroBiometria(erroComNome('NotAllowedError'))).toMatch(
      /não foi confirmada/
    );
  });

  it('avisa quando a digital já está ativada neste aparelho', () => {
    const erro = new WebAuthnError({
      message: 'já existe',
      code: 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED',
      cause: erroComNome('InvalidStateError'),
    });
    expect(mensagemErroBiometria(erro)).toMatch(/já está ativada/);
  });

  it('sugere o PIN quando o endereço não permite biometria', () => {
    expect(mensagemErroBiometria(erroComNome('SecurityError'))).toMatch(/PIN/);
  });

  it('tem uma mensagem para qualquer outro erro', () => {
    expect(mensagemErroBiometria('???')).toMatch(/PIN/);
  });

  describe('ativar e desativar depois (#203)', () => {
    const credencialCriada = {
      id: 'cred-123',
      rawId: 'cred-123',
      type: 'public-key',
      clientExtensionResults: {},
      response: { clientDataJSON: 'x', attestationObject: 'y' },
    } as Awaited<ReturnType<typeof startRegistration>>;

    it('ativando pela Minha conta, guarda o id da chave e o celular da API', async () => {
      vi.mocked(startRegistration).mockResolvedValue(credencialCriada);
      vi.mocked(requisicao)
        .mockResolvedValueOnce({ challenge: 'abc' })
        .mockResolvedValueOnce({
          mensagem: 'Pronto!',
          id_credencial: 'cred-123',
          telefone: '5561988887777',
        });

      await expect(ativarBiometria()).resolves.toBe('Pronto!');

      expect(biometriaAtivaNesteAparelho()).toBe(true);
      expect(localStorage.getItem('vero_biometria_credencial')).toBe(
        'cred-123'
      );
      // Sem o 55: a tela de Entrar usa DDD e número
      expect(telefoneDaBiometria()).toBe('61988887777');
    });

    it('desativa apagando a chave deste aparelho no Vero', async () => {
      localStorage.setItem('vero_biometria_ativa', 'true');
      localStorage.setItem('vero_biometria_credencial', 'cred-123');
      localStorage.setItem('vero_biometria_telefone', '61988887777');
      vi.mocked(requisicao).mockResolvedValueOnce({});

      await expect(desativarBiometria()).resolves.toMatch(/use o seu PIN/);

      expect(vi.mocked(requisicao).mock.calls[0]).toEqual([
        '/api/v1/auth/webauthn/cred-123',
        { method: 'DELETE' },
      ]);
      expect(biometriaAtivaNesteAparelho()).toBe(false);
      expect(localStorage.getItem('vero_biometria_credencial')).toBeNull();
      expect(telefoneDaBiometria()).toBeNull();
    });

    it('desativa aqui mesmo se a chave já não estava no Vero', async () => {
      localStorage.setItem('vero_biometria_ativa', 'true');
      localStorage.setItem('vero_biometria_credencial', 'cred-123');
      vi.mocked(requisicao).mockRejectedValueOnce(
        new ErroApi(404, 'A digital deste aparelho já não estava ativada.')
      );

      await desativarBiometria();

      expect(biometriaAtivaNesteAparelho()).toBe(false);
    });

    it('ativada antes desta versão (sem id guardado), desativa só no aparelho', async () => {
      localStorage.setItem('vero_biometria_ativa', 'true');

      await desativarBiometria();

      expect(requisicao).not.toHaveBeenCalled();
      expect(biometriaAtivaNesteAparelho()).toBe(false);
    });

    it('sem internet, continua ativada e avisa', async () => {
      localStorage.setItem('vero_biometria_ativa', 'true');
      localStorage.setItem('vero_biometria_credencial', 'cred-123');
      vi.mocked(requisicao).mockRejectedValueOnce(
        new ErroApi(0, 'Não foi possível conectar ao servidor.')
      );

      await expect(desativarBiometria()).rejects.toThrow(/conectar/);
      expect(biometriaAtivaNesteAparelho()).toBe(true);
    });
  });
});
