import React, { useEffect, useState } from 'react';
import {
  AlertaStatus,
  BarraNavegacao,
  Botao,
  IconArrowLeft,
  IconDigital,
} from '../../components';
import { useNavegacao } from '../../router';
import {
  ErroApi,
  ativarBiometria,
  biometriaAtivaNesteAparelho,
  biometriaDisponivel,
  desativarBiometria,
  mensagemErroBiometria,
  obterTitularAtivo,
} from '../../servicos';
import styles from './MinhaConta.module.css';

/**
 * Minha conta (#203): ativar ou desativar a entrada com digital ou rosto neste
 * aparelho a qualquer momento (RF02). O PIN continua valendo sempre.
 */
export const MinhaConta: React.FC = () => {
  const { navegar } = useNavegacao();
  const [ativa, setAtiva] = useState(biometriaAtivaNesteAparelho);
  // null enquanto confere se o aparelho tem leitor
  const [temLeitor, setTemLeitor] = useState<boolean | null>(null);
  const [processando, setProcessando] = useState(false);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // A digital é de quem está logado; acompanhando outra pessoa, não dá para mudar
  const titularAtivo = obterTitularAtivo();

  useEffect(() => {
    let montado = true;
    biometriaDisponivel().then((disponivel) => {
      if (montado) setTemLeitor(disponivel);
    });
    return () => {
      montado = false;
    };
  }, []);

  const alternar = async () => {
    if (processando) return;
    setProcessando(true);
    setSucesso(null);
    setErro(null);
    try {
      if (ativa) {
        setSucesso(await desativarBiometria());
        setAtiva(false);
      } else {
        setSucesso(await ativarBiometria());
        setAtiva(true);
      }
    } catch (e) {
      setErro(e instanceof ErroApi ? e.detalhe : mensagemErroBiometria(e));
    } finally {
      setProcessando(false);
    }
  };

  // Desativar sempre é possível; ativar precisa de leitor no aparelho
  const podeMudar = !titularAtivo && (ativa || temLeitor === true);

  return (
    <div className={styles.pageWrapper}>
      <BarraNavegacao rotaAtiva="/minha-conta" />

      <main className={styles.pageContainer}>
        <div className={styles.cabecalho}>
          <button
            type="button"
            className={styles.btnVoltar}
            onClick={() => navegar('/inicio')}
          >
            <IconArrowLeft size={20} aria-hidden="true" />
            <span>Voltar ao Início</span>
          </button>
          <h1 className={styles.tituloPrincipal}>Minha conta</h1>
          <p className={styles.subtituloPrincipal}>
            Escolha como você prefere entrar no Vero neste aparelho.
          </p>
        </div>

        <section className={styles.card} aria-labelledby="titulo-digital">
          <div className={styles.topoCard}>
            <span className={styles.icone} aria-hidden="true">
              <IconDigital size={32} />
            </span>
            <div>
              <h2 id="titulo-digital" className={styles.tituloCard}>
                Entrar com digital ou rosto
              </h2>
              <p
                className={`${styles.situacao} ${
                  ativa ? styles.situacaoAtiva : styles.situacaoDesativada
                }`}
              >
                {ativa ? 'Ativada neste aparelho' : 'Desativada neste aparelho'}
              </p>
            </div>
          </div>

          <p className={styles.texto}>
            {ativa
              ? 'Na tela de entrada, toque em "Entrar com digital ou rosto" e confirme no celular, sem digitar o PIN.'
              : 'Ative para entrar no Vero tocando no leitor de digital ou olhando para a câmera, sem digitar o PIN.'}{' '}
            A digital fica só no seu aparelho: o Vero nunca recebe.
          </p>

          {titularAtivo ? (
            <AlertaStatus tipo="aviso">
              {`Você está acompanhando a conta de ${titularAtivo.nome}. Para mudar a sua digital, volte para a sua própria conta.`}
            </AlertaStatus>
          ) : (
            !ativa &&
            temLeitor === false && (
              <AlertaStatus tipo="aviso">
                Este aparelho não tem leitor de digital ou de rosto que o Vero
                consiga usar. Continue entrando com o PIN.
              </AlertaStatus>
            )
          )}

          {podeMudar && (
            <Botao
              type="button"
              variant={ativa ? 'secondary' : 'primary'}
              fullWidth
              carregando={processando}
              textoCarregando={ativa ? 'Desativando…' : 'Confirme no aparelho…'}
              icone={<IconDigital size={24} />}
              onClick={alternar}
            >
              {ativa
                ? 'Desativar a digital neste aparelho'
                : 'Ativar a digital neste aparelho'}
            </Botao>
          )}

          <div aria-live="polite">
            {sucesso && <AlertaStatus tipo="sucesso">{sucesso}</AlertaStatus>}
            {erro && <AlertaStatus tipo="erro">{erro}</AlertaStatus>}
          </div>

          <p className={styles.nota}>O PIN continua funcionando sempre.</p>
        </section>
      </main>
    </div>
  );
};
