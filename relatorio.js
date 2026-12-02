/* ============================================================
   RELATORIO.JS - Relatório com Tratamento Total de Erros
   ============================================================ */

function extrairDataHoraSegura(raw) {
    if (!raw) return { data: 'Data Indefinida', hora: '--:--', isoData: '0000-00-00' };

    // Formato Array do Spring Boot: [2026, 10, 23, 11, 15, 50]
    if (Array.isArray(raw)) {
        const ano = raw[0];
        const mes = String(raw[1]).padStart(2, '0');
        const dia = String(raw[2]).padStart(2, '0');
        const hora = String(raw[3] || 0).padStart(2, '0');
        const min = String(raw[4] || 0).padStart(2, '0');
        return {
            data: `${dia}/${mes}/${ano}`,
            hora: `${hora}:${min}`,
            isoData: `${ano}-${mes}-${dia}`
        };
    }

    // Formato String ISO: "2026-10-23T11:15:50"
    const str = String(raw).replace(' ', 'T');
    const partes = str.split('T');

    if (partes.length >= 1 && partes[0].includes('-')) {
        const [ano, mes, dia] = partes[0].split('-');
        const horaStr = partes[1] ? partes[1].substring(0, 5) : '--:--';
        return {
            data: `${dia}/${mes}/${ano}`,
            hora: horaStr,
            isoData: partes[0]
        };
    }

    return { data: 'Data Indefinida', hora: '--:--', isoData: '0000-00-00' };
}

async function abrirRelatorioPronto() {
    const modal = document.getElementById('modal-relatorio');
    const containerConteudo = document.getElementById('conteudo-relatorio-modal');

    if (modal) modal.style.display = 'flex';
    if (!containerConteudo) return;

    // Spinner inicial
    containerConteudo.innerHTML = `
        <div style="text-align:center; padding: 30px; color: #64748b;">
            <i class="fas fa-spinner fa-spin fa-2x"></i>
            <p style="margin-top: 12px; font-weight: 600;">Buscando histórico na base de dados...</p>
        </div>
    `;

    try {
        const urlBase = (window.CONFIG && window.CONFIG.API_URL) ? window.CONFIG.API_URL : 'http://localhost:8080/api/rios';
        const urlFinal = `${urlBase}/todos`;

        console.log("Solicitando relatório para:", urlFinal);

        // Timeout de 5 segundos para não travar a tela se o backend demorar
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);

        const resposta = await fetch(urlFinal, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (!resposta.ok) {
            throw new Error(`Servidor respondeu com Erro HTTP ${resposta.status}`);
        }

        const dadosHistorico = await resposta.json();
        console.log("Dados recebidos do banco:", dadosHistorico);

        if (!Array.isArray(dadosHistorico) || dadosHistorico.length === 0) {
            containerConteudo.innerHTML = `
                <div style="text-align:center; padding: 30px; color: #64748b;">
                    <i class="fas fa-database fa-2x" style="margin-bottom: 10px; color: #cbd5e1;"></i>
                    <p style="font-weight: 700;">Nenhum registro encontrado no banco de dados.</p>
                </div>
            `;
            return;
        }

        const dataEmissao = new Date().toLocaleDateString('pt-BR');
        const horaEmissao = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

        // Agrupa os registros por DATA e SENSOR
        const relatorioAgrupado = {};
        let totalAlertasGerais = 0;

        dadosHistorico.forEach(item => {
            let sId = item.sensorId || item.sensor_id || 'SENSOR_01';
            const sIdStr = String(sId).toUpperCase();
            let nomeLocal = 'Rotatória do Cristo';

            if (sIdStr.includes('SESC') || sIdStr === 'SENSOR_02' || sId === 2) {
                sId = 'SENSOR_02';
                nomeLocal = 'SESC São Carlos';
            } else {
                sId = 'SENSOR_01';
            }

            const infoDH = extrairDataHoraSegura(item.dataHora || item.data_hora);
            const chaveGrupo = `${infoDH.data}_${sId}`;

            if (!relatorioAgrupado[chaveGrupo]) {
                relatorioAgrupado[chaveGrupo] = {
                    data: infoDH.data,
                    isoData: infoDH.isoData,
                    sensorId: sId,
                    nome: nomeLocal,
                    statusPessimo: 'NORMAL',
                    nivelMaximo: 0,
                    qtdAlertas: 0,
                    totalLeituras: 0,
                    horariosAlertas: []
                };
            }

            const grupo = relatorioAgrupado[chaveGrupo];
            grupo.totalLeituras += 1;

            const nivelNum = parseFloat(item.nivelAgua ?? item.nivel_agua ?? 0) || 0;
            if (nivelNum > grupo.nivelMaximo) {
                grupo.nivelMaximo = nivelNum;
            }

            const status = String(item.status || 'NORMAL').toUpperCase();
            const statusSemAcento = status.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

            if (statusSemAcento.includes('CRITIC')) {
                grupo.statusPessimo = 'CRÍTICO';
                grupo.qtdAlertas += 1;
                totalAlertasGerais += 1;
                if (!grupo.horariosAlertas.includes(infoDH.hora)) grupo.horariosAlertas.push(infoDH.hora);
            } else if (statusSemAcento.includes('ATENC')) {
                if (grupo.statusPessimo !== 'CRÍTICO') grupo.statusPessimo = 'ATENÇÃO';
                grupo.qtdAlertas += 1;
                totalAlertasGerais += 1;
                if (!grupo.horariosAlertas.includes(infoDH.hora)) grupo.horariosAlertas.push(infoDH.hora);
            }
        });

        // Ordena por data (mais recente primeiro)
        const chavesOrdenadas = Object.keys(relatorioAgrupado).sort((a, b) => {
            return relatorioAgrupado[b].isoData.localeCompare(relatorioAgrupado[a].isoData);
        });

        let linhasTabelaHTML = '';

        chavesOrdenadas.forEach(chave => {
            const grupo = relatorioAgrupado[chave];
            const temAlertas = grupo.qtdAlertas > 0;

            let corStatus = '#10b981'; // Verde
            if (grupo.statusPessimo === 'ATENÇÃO') corStatus = '#f59e0b'; // Laranja
            if (grupo.statusPessimo === 'CRÍTICO') corStatus = '#ef4444'; // Vermelho

            const detalheHorarios = temAlertas 
                ? `Alertas às: <strong>${grupo.horariosAlertas.join(', ')}</strong>`
                : '<span style="color: #10b981;">Sem ocorrências de risco registradas.</span>';

            linhasTabelaHTML += `
                <tr style="border-bottom: 1px solid #f1f5f9;">
                    <td style="padding: 12px 8px; font-weight: 800; color: #1e293b;">${grupo.data}</td>
                    <td style="padding: 12px 8px; font-weight: 600;">${grupo.nome}</td>
                    <td style="padding: 12px 8px; text-align: center; color: ${corStatus}; font-weight: 800;">${grupo.statusPessimo}</td>
                    <td style="padding: 12px 8px; text-align: center; font-weight: 700;">${grupo.nivelMaximo.toFixed(2)} m</td>
                    <td style="padding: 12px 8px; text-align: center; font-weight: 600; color: ${temAlertas ? '#ef4444' : '#64748b'};">
                        ${grupo.qtdAlertas} alerta(s) <br><small style="color:#94a3b8;">(${grupo.totalLeituras} leituras)</small>
                    </td>
                    <td style="padding: 12px 8px; font-size: 0.8rem; color: #475569;">${detalheHorarios}</td>
                </tr>
            `;
        });

        const datasUnicas = [...new Set(chavesOrdenadas.map(c => relatorioAgrupado[c].data))];

        containerConteudo.innerHTML = `
            <div class="relatorio-cabecalho" style="margin-bottom: 16px;">
                <h4 style="margin: 0 0 4px 0; font-size: 1.1rem; font-weight: 800; color: #0f172a;">
                    FLOODPATH - Relatório Consolidado de Alagamentos
                </h4>
                <p style="margin: 0; font-size: 0.8rem; color: #64748b;">
                    Emissão: ${dataEmissao} às ${horaEmissao} | Dias Monitorados: <strong>${datasUnicas.length} dia(s)</strong> (${datasUnicas.join(', ')})
                </p>
            </div>

            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center;">
                <span style="color: #334155; font-size: 0.85rem; font-weight: 700;">
                    Total de Registros Analisados no Banco:
                </span>
                <span style="color: #2563eb; font-size: 1rem; font-weight: 800;">
                    ${dadosHistorico.length} leituras
                </span>
            </div>

            <div style="max-height: 420px; overflow-y: auto;">
                <table style="width: 100%; border-collapse: collapse; font-size: 0.85rem; text-align: left;">
                    <thead style="position: sticky; top: 0; background: #ffffff; z-index: 10;">
                        <tr style="border-bottom: 2px solid #e2e8f0; color: #334155; font-size: 0.75rem; text-transform: uppercase;">
                            <th style="padding: 8px;">Data</th>
                            <th style="padding: 8px;">Ponto / Sensor</th>
                            <th style="padding: 8px; text-align: center;">Status no Dia</th>
                            <th style="padding: 8px; text-align: center;">Nível Máx.</th>
                            <th style="padding: 8px; text-align: center;">Alertas</th>
                            <th style="padding: 8px;">Resumo dos Horários</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${linhasTabelaHTML}
                    </tbody>
                </table>
            </div>
        `;

    } catch (erro) {
        console.error("Erro no relatório:", erro);
        containerConteudo.innerHTML = `
            <div style="text-align:center; padding: 25px; color: #ef4444;">
                <i class="fas fa-exclamation-triangle fa-2x" style="margin-bottom: 10px; color: #f87171;"></i>
                <h4 style="margin: 5px 0; color: #dc2626;">Não foi possível carregar o relatório</h4>
                <p style="font-size: 0.85rem; color: #64748b; margin-top: 5px;">
                    Detalhe: <code>${erro.message}</code>
                </p>
                <p style="font-size: 0.75rem; color: #94a3b8; margin-top: 10px;">
                    Certifique-se de que o projeto Java (Spring Boot) está rodando e recarregue com Ctrl + F5.
                </p>
            </div>
        `;
    }
}

function fecharModalRelatorio() {
    const modal = document.getElementById('modal-relatorio');
    if (modal) modal.style.display = 'none';
}

function fecharModalRelatorioFora(event) {
    if (event.target.id === 'modal-relatorio') {
        fecharModalRelatorio();
    }
}

window.abrirModalRelatorio = abrirRelatorioPronto;
window.abrirRelatorioPronto = abrirRelatorioPronto;
window.fecharModalRelatorio = fecharModalRelatorio;
window.fecharModalRelatorioFora = fecharModalRelatorioFora;