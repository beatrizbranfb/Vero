import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MinhaConta } from './MinhaConta';
import * as servicos from '../../servicos';

const mockNavegar = vi.fn();

vi.mock('../../router', () => ({
  useNavegacao: () => ({ navegar: mockNavegar, rota: '/minha-conta' }),
}));

vi.mock('../../servicos', async (original) => ({
  ...(await original<typeof import('../../servicos')>()),
  ativarBiometria: vi.fn(),
  desativarBiometria: vi.fn(),
  biometriaAtivaNesteAparelho: vi.fn(),
  biometriaDisponivel: vi.fn(),
  obterTitularAtivo: vi.fn(),
}));

describe('Minha conta: digital neste aparelho (#203)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(servicos.biometriaAtivaNesteAparelho).mockReturnValue(false);
    vi.mocked(servicos.biometriaDisponivel).mockResolvedValue(true);
    vi.mocked(servicos.obterTitularAtivo).mockReturnValue(null);
  });

  it('ativa a digital depois de ter dito "Agora não" no primeiro login', async () => {
    vi.mocked(servicos.ativarBiometria).mockResolvedValue(
      'Pronto! Da próxima vez, você pode entrar com sua digital.'
    );
    render(<MinhaConta />);

    expect(
      screen.getByRole('heading', { level: 1, name: /minha conta/i })
    ).toBeInTheDocument();
    expect(screen.getByText('Desativada neste aparelho')).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole('button', {
        name: /ativar a digital neste aparelho/i,
      })
    );

    expect(await screen.findByText(/pronto!/i)).toBeInTheDocument();
    expect(servicos.ativarBiometria).toHaveBeenCalledWith();
    expect(screen.getByText('Ativada neste aparelho')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /desativar a digital/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/o pin continua funcionando sempre/i)
    ).toBeInTheDocument();
  });

  it('desativa a digital e lembra que o PIN continua valendo', async () => {
    vi.mocked(servicos.biometriaAtivaNesteAparelho).mockReturnValue(true);
    vi.mocked(servicos.desativarBiometria).mockResolvedValue(
      'A digital foi desativada neste aparelho. Para entrar, use o seu PIN.'
    );
    render(<MinhaConta />);

    expect(screen.getByText('Ativada neste aparelho')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: /desativar a digital neste aparelho/i,
      })
    );

    expect(
      await screen.findByText(/foi desativada neste aparelho/i)
    ).toBeInTheDocument();
    expect(servicos.desativarBiometria).toHaveBeenCalled();
    expect(screen.getByText('Desativada neste aparelho')).toBeInTheDocument();
  });

  it('explica quando o aparelho não tem leitor de digital ou rosto', async () => {
    vi.mocked(servicos.biometriaDisponivel).mockResolvedValue(false);
    render(<MinhaConta />);

    expect(
      await screen.findByText(/não tem leitor de digital ou de rosto/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /ativar a digital/i })
    ).not.toBeInTheDocument();
  });

  it('deixa desativar mesmo se o leitor sumiu do aparelho', async () => {
    vi.mocked(servicos.biometriaAtivaNesteAparelho).mockReturnValue(true);
    vi.mocked(servicos.biometriaDisponivel).mockResolvedValue(false);
    render(<MinhaConta />);

    expect(
      await screen.findByRole('button', { name: /desativar a digital/i })
    ).toBeInTheDocument();
  });

  it('mostra a mensagem simples quando a pessoa cancela no aparelho', async () => {
    const cancelado = new Error('cancelado');
    cancelado.name = 'NotAllowedError';
    vi.mocked(servicos.ativarBiometria).mockRejectedValue(cancelado);
    render(<MinhaConta />);

    fireEvent.click(
      await screen.findByRole('button', { name: /ativar a digital/i })
    );

    expect(
      await screen.findByText(/a digital não foi confirmada/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Desativada neste aparelho')).toBeInTheDocument();
  });

  it('não deixa mudar a digital acompanhando a conta de outra pessoa', async () => {
    vi.mocked(servicos.obterTitularAtivo).mockReturnValue({
      id: 'tit-1',
      nome: 'Dona Lurdes',
    } as ReturnType<typeof servicos.obterTitularAtivo>);
    render(<MinhaConta />);

    expect(
      await screen.findByText(/acompanhando a conta de dona lurdes/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /ativar a digital/i })
    ).not.toBeInTheDocument();
  });

  it('volta para o Início', () => {
    render(<MinhaConta />);

    fireEvent.click(screen.getByRole('button', { name: /voltar ao início/i }));

    expect(mockNavegar).toHaveBeenCalledWith('/inicio');
  });
});
