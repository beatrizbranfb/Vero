import { describe, it, expect } from 'vitest';
import { contasNoGrafico, Lancamento, saldoPorDia } from './dadosDoMes';

const lancamento = (
  dia: number,
  tipo: Lancamento['tipo'],
  centavos: number,
  origem = 'manual'
): Lancamento => ({
  id: `${tipo}-${dia}-${centavos}`,
  data: `2026-11-${String(dia).padStart(2, '0')}`,
  dia,
  tipo,
  centavos,
  categoria: tipo === 'entrada' ? 'Recebimento' : 'Gasto',
  categoriaId: null,
  origem,
});

const ultimo = (pontos: { saldo: number }[]) => pontos[pontos.length - 1].saldo;

describe('gráfico de saldo no mês', () => {
  const ENTRADA = lancamento(1, 'entrada', 300000); // R$ 3.000,00 no dia 1
  const GASTO = lancamento(3, 'gasto', 5000); // R$ 50,00 no dia 3

  it('sem contas, soma só entradas e gastos', () => {
    expect(saldoPorDia([ENTRADA, GASTO], 4)).toEqual([
      { dia: 1, saldo: 300000 },
      { dia: 2, saldo: 300000 },
      { dia: 3, saldo: 295000 },
      { dia: 4, saldo: 295000 },
    ]);
  });

  it('desconta a conta que já venceu no dia do vencimento', () => {
    const pontos = saldoPorDia([ENTRADA, GASTO], 4, [
      { dia: 2, centavos: 18550 },
    ]);

    expect(pontos[0].saldo).toBe(300000);
    expect(pontos[1].saldo).toBe(281450);
    expect(ultimo(pontos)).toBe(276450);
  });

  it('desconta hoje a conta que ainda vai vencer, como o saldo disponível', () => {
    const pontos = saldoPorDia([ENTRADA], 10, [{ dia: 25, centavos: 90000 }]);

    expect(pontos[8].saldo).toBe(300000); // dia 9: ainda não reservada
    expect(ultimo(pontos)).toBe(210000); // dia 10 (hoje): já reservada
  });

  it('não desconta duas vezes a conta fixa paga automaticamente (RF18)', () => {
    const automatico = lancamento(5, 'gasto', 90000, 'recorrente');

    const pontos = saldoPorDia([ENTRADA, automatico], 6, [
      { dia: 5, centavos: 90000 },
    ]);

    expect(ultimo(pontos)).toBe(210000);
  });

  it('termina no mesmo valor do card: entradas − gastos − contas do mês', () => {
    const itens = [
      ENTRADA,
      GASTO,
      lancamento(8, 'gasto', 12000),
      lancamento(12, 'gasto', 90000, 'recorrente'),
    ];
    const contas = [
      { dia: 12, centavos: 90000 }, // paga (lançada automaticamente)
      { dia: 5, centavos: 18550 }, // vencida
      { dia: 28, centavos: 9990 }, // a vencer
    ];

    const entradas = 300000;
    const gastos = 5000 + 12000; // sem o lançamento automático
    const totalContas = 90000 + 18550 + 9990;

    expect(ultimo(saldoPorDia(itens, 15, contas))).toBe(
      entradas - gastos - totalContas
    );
  });

  it('pega só as contas do mês, com o valor em centavos', () => {
    expect(
      contasNoGrafico(
        [
          { vencimento_em: '2026-11-05', valor: 185.5 },
          { vencimento_em: '2026-11-30', valor: '99.90' },
          { vencimento_em: '2026-12-05', valor: 900 },
          { vencimento_em: '2026-10-31', valor: 50 },
        ],
        '2026-11'
      )
    ).toEqual([
      { dia: 5, centavos: 18550 },
      { dia: 30, centavos: 9990 },
    ]);
  });
});
