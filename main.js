/* ============================================================
   MAIN.JS - Gestão de Sensores e Painel Principal
   ============================================================ */
console.log('Main JS inicializado.');

const API_URL = (window.CONFIG && window.CONFIG.API_URL) ? window.CONFIG.API_URL : 'http://localhost:8080/api/rios';

window.statusSensor01 = 'NORMAL';
window.statusSensor02 = 'NORMAL';
window.statusAtualMaquete = 'NORMAL';

let nivelSensor01 = null;
let nivelSensor02 = null;
let abaAtivaAtual = 'geral';
let sseMain = null;

function normalizarStatus(status) {
    if (!status) return 'NORMAL';
    const limpo = String(status).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (limpo.includes('CRITIC') || limpo.includes('ALAGAD') || limpo.includes('INUND')) return 'CRÍTICO';
    if (limpo.includes('ATENC') || limpo.includes('SUBIND') || limpo.includes('ALERTA')) return 'ATENÇÃO';
    return 'NORMAL';
}

function identificarSensor(item) {
    if (!item) return '';
    const jsonTexto = JSON.stringify(item).toUpperCase();
    if (jsonTexto.includes('CRISTO') || jsonTexto.includes('SENSOR_01') || jsonTexto.includes('SENSOR_1')) return 'SENSOR_01';
    if (jsonTexto.includes('SESC') || jsonTexto.includes('SENSOR_02') || jsonTexto.includes('SENSOR_2')) return 'SENSOR_02';
    
    const idRaw = String(item.sensorId ?? item.sensor_id ?? item.idSensor ?? '');
    if (idRaw === '1') return 'SENSOR_01';
    if (idRaw === '2') return 'SENSOR_02';
    return '';
}

function aplicarLeituraNaInterface(leitura, sensorForcado = null) {
    if (!leitura) return;

    const statusAnteriorS1 = window.statusSensor01;
    const statusAnteriorS2 = window.statusSensor02;

    const sensor = sensorForcado || identificarSensor(leitura);
    const statusNorm = normalizarStatus(leitura.status || leitura.estado || leitura.situacao);
    const nivel = leitura.nivelAgua ?? leitura.nivel_agua ?? leitura.nivel ?? leitura.valor ?? null;

    if (sensor === 'SENSOR_01') {
        window.statusSensor01 = statusNorm;
        if (nivel !== null) nivelSensor01 = nivel;
    } else if (sensor === 'SENSOR_02') {
        window.statusSensor02 = statusNorm;
        if (nivel !== null) nivelSensor02 = nivel;
    }

    let statusGeral = 'NORMAL';
    if (window.statusSensor01 === 'CRÍTICO' || window.statusSensor02 === 'CRÍTICO') {
        statusGeral = 'CRÍTICO';
    } else if (window.statusSensor01 === 'ATENÇÃO' || window.statusSensor02 === 'ATENÇÃO') {
        statusGeral = 'ATENÇÃO';
    }
    window.statusAtualMaquete = statusGeral;

    atualizarPainelVisualizacao();
    atualizarMarcadorMapa('overlay-bloqueio', 'label-bloqueio', window.statusSensor01);
    atualizarMarcadorMapa('overlay-subindo', 'label-subindo', window.statusSensor02);

    if (typeof verificarEAtualizarFotosPorStatus === 'function') {
        verificarEAtualizarFotosPorStatus();
    }

    if ((statusAnteriorS1 !== window.statusSensor01 || statusAnteriorS2 !== window.statusSensor02) && typeof window.recalcularRotaAtiva === 'function') {
        window.recalcularRotaAtiva();
    }
}

function iniciarEscutaTempoRealMain() {
    try {
        if (sseMain) sseMain.close();
        sseMain = new EventSource(`${API_URL}/stream`);

        sseMain.addEventListener('nova-leitura', function (e) {
            try {
                const leitura = JSON.parse(e.data);
                aplicarLeituraNaInterface(leitura);
            } catch (err) {
                console.error('Erro ao ler evento SSE no main.js:', err);
            }
        });
    } catch (err) {
        console.warn('SSE indisponível no main.js:', err);
    }
}

async function buscarDadosDoRio() {
    try {
        // Tenta primeiro /todos (endpoint usado no relatorio.js) e faz fallback para API_URL
        let resposta = await fetch(`${API_URL}/todos`);
        if (!resposta.ok) {
            resposta = await fetch(API_URL);
        }
        if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);

        const dados = await resposta.json();
        const lista = Array.isArray(dados) ? dados : (dados && Array.isArray(dados.content) ? dados.content : (dados ? [dados] : []));

        if (lista.length > 0) {
            const listaOrdenada = [...lista].sort((a, b) => (Number(b.id || 0) - Number(a.id || 0)));

            const sensor1 = listaOrdenada.find(item => identificarSensor(item) === 'SENSOR_01');
            const sensor2 = listaOrdenada.find(item => identificarSensor(item) === 'SENSOR_02');

            if (sensor1) aplicarLeituraNaInterface(sensor1, 'SENSOR_01');
            if (sensor2) aplicarLeituraNaInterface(sensor2, 'SENSOR_02');
        }
    } catch (erro) {
        console.warn("Aviso ao ligar com a API:", erro);
    } finally {
        atualizarPainelVisualizacao();
        atualizarMarcadorMapa('overlay-bloqueio', 'label-bloqueio', window.statusSensor01);
        atualizarMarcadorMapa('overlay-subindo', 'label-subindo', window.statusSensor02);
    }
}

function alternarAbaSensor(aba, elementoBotao) {
    abaAtivaAtual = aba;

    const botoes = document.querySelectorAll('.sensor-tabs .tab-btn');
    botoes.forEach(btn => {
        btn.style.background = '#e2e8f0';
        btn.style.color = '#475569';
    });

    if (elementoBotao) {
        elementoBotao.style.background = '#3b82f6';
        elementoBotao.style.color = 'white';
    }

    atualizarPainelVisualizacao();
}

function atualizarPainelVisualizacao() {
    const elTitulo = document.getElementById('titulo-card-sensor');
    const elIcone = document.getElementById('icone-card-sensor');
    const elTag = document.getElementById('tag-sensor');
    const elStatusTitulo = document.getElementById('status-cidade-titulo');
    const elDesc = document.getElementById('status-cidade-descricao');
    const elVias = document.getElementById('vias-count');
    const elAlagamentos = document.getElementById('alagamentos-count');

    if (!elStatusTitulo) return;

    if (abaAtivaAtual === 'geral') {
        if (elTitulo) elTitulo.innerText = 'Situação da Cidade';
        if (elIcone) elIcone.className = 'fas fa-city';
        if (elTag) elTag.innerText = 'STATUS GERAL';

        elStatusTitulo.innerText = `Estado ${window.statusAtualMaquete.charAt(0) + window.statusAtualMaquete.slice(1).toLowerCase()}`;
        
        let desc = 'Sensores a operar dentro da normalidade.';
        if (window.statusAtualMaquete !== 'NORMAL') {
            desc = `[Cristo]: ${window.statusSensor01} | [SESC]: ${window.statusSensor02}`;
        }
        if (elDesc) elDesc.innerText = desc;

        let vias = 0;
        let alagamentos = 0;
        if (window.statusSensor01 === 'ATENÇÃO') { vias += 1; alagamentos += 1; }
        if (window.statusSensor01 === 'CRÍTICO') { vias += 3; alagamentos += 2; }
        if (window.statusSensor02 === 'ATENÇÃO') { vias += 1; alagamentos += 1; }
        if (window.statusSensor02 === 'CRÍTICO') { vias += 2; alagamentos += 1; }

        if (elVias) elVias.innerText = vias < 10 ? `0${vias}` : `${vias}`;
        if (elAlagamentos) elAlagamentos.innerText = alagamentos < 10 ? `0${alagamentos}` : `${alagamentos}`;

    } else if (abaAtivaAtual === '1') {
        if (elTitulo) elTitulo.innerText = 'Sensor Cristo (Sensor 1)';
        if (elIcone) elIcone.className = 'fas fa-water';
        if (elTag) elTag.innerText = 'STATUS SENSOR 01';

        elStatusTitulo.innerText = `Estado ${window.statusSensor01.charAt(0) + window.statusSensor01.slice(1).toLowerCase()}`;
        if (elDesc) elDesc.innerText = nivelSensor01 !== null ? `Nível: ${nivelSensor01}m` : 'Nível dentro da normalidade';

        if (elVias) elVias.innerText = window.statusSensor01 === 'CRÍTICO' ? '03' : (window.statusSensor01 === 'ATENÇÃO' ? '01' : '00');
        if (elAlagamentos) elAlagamentos.innerText = window.statusSensor01 === 'CRÍTICO' ? '02' : (window.statusSensor01 === 'ATENÇÃO' ? '01' : '00');

    } else if (abaAtivaAtual === '2') {
        if (elTitulo) elTitulo.innerText = 'Sensor SESC (Sensor 2)';
        if (elIcone) elIcone.className = 'fas fa-water';
        if (elTag) elTag.innerText = 'STATUS SENSOR 02';

        elStatusTitulo.innerText = `Estado ${window.statusSensor02.charAt(0) + window.statusSensor02.slice(1).toLowerCase()}`;
        if (elDesc) elDesc.innerText = nivelSensor02 !== null ? `Nível: ${nivelSensor02}m` : 'Nível dentro da normalidade';

        if (elVias) elVias.innerText = window.statusSensor02 === 'CRÍTICO' ? '02' : (window.statusSensor02 === 'ATENÇÃO' ? '01' : '00');
        if (elAlagamentos) elAlagamentos.innerText = window.statusSensor02 === 'CRÍTICO' ? '01' : (window.statusSensor02 === 'ATENÇÃO' ? '01' : '00');
    }
}

function atualizarMarcadorMapa(idOverlay, idLabel, statusSensor) {
    const elOverlay = document.getElementById(idOverlay);
    const labelOverlay = document.getElementById(idLabel);

    if (!elOverlay) return;

    const statusNorm = normalizarStatus(statusSensor);
    elOverlay.classList.remove('status-critico', 'status-atencao');

    const olContainer = elOverlay.parentElement && elOverlay.parentElement.classList.contains('ol-overlay-container')
        ? elOverlay.parentElement
        : null;

    if (statusNorm === 'CRÍTICO') {
        elOverlay.style.setProperty('display', 'flex', 'important');
        if (olContainer) olContainer.style.setProperty('display', 'block', 'important');
        elOverlay.classList.add('status-critico');
        if (labelOverlay) labelOverlay.innerText = 'ÁREA INUNDADA';
    } else if (statusNorm === 'ATENÇÃO') {
        elOverlay.style.setProperty('display', 'flex', 'important');
        if (olContainer) olContainer.style.setProperty('display', 'block', 'important');
        elOverlay.classList.add('status-atencao');
        if (labelOverlay) labelOverlay.innerText = 'NÍVEL SUBINDO';
    } else {
        elOverlay.style.setProperty('display', 'none', 'important');
        if (labelOverlay) labelOverlay.innerText = '';
    }
}

function exibirAlertaBloqueioDestino(mensagem, tipo = 'critico', tituloCustom = null) {
    const containerAlerta = document.getElementById('mensagem-sistema') || document.body;

    const alertaAntigo = document.querySelector('.toast-alerta-bloqueio');
    if (alertaAntigo) alertaAntigo.remove();

    const isAtencao = (tipo === 'atencao' || tipo === 'ATENÇÃO');
    const classeTipo = isAtencao ? 'atencao' : 'critico';
    const icone = isAtencao ? 'fa-exclamation-triangle' : 'fa-ban';
    const titulo = tituloCustom || (isAtencao ? 'ATENÇÃO! NÍVEL SUBINDO' : 'ROTA BLOQUEADA!');

    const divAlerta = document.createElement('div');
    divAlerta.className = `toast-alerta-bloqueio ${classeTipo}`;
    divAlerta.innerHTML = `
        <div class="toast-content" style="display:flex; align-items:center; gap:12px;">
            <i class="fas ${icone}" style="font-size:1.5rem;"></i>
            <div>
                <strong>${titulo}</strong>
                <p style="margin:2px 0 0 0; font-size:0.85rem;">${mensagem || 'O destino selecionado está em uma zona de risco.'}</p>
            </div>
        </div>
    `;

    containerAlerta.appendChild(divAlerta);

    setTimeout(() => {
        if (divAlerta.parentElement) divAlerta.remove();
    }, 4500);
}

function abrirModalSuporte() {
    const modal = document.getElementById('modal-suporte');
    if (modal) modal.classList.add('ativo');
}

function fecharModalSuporte() {
    const modal = document.getElementById('modal-suporte');
    if (modal) modal.classList.remove('ativo');
}

function fecharModalSuporteFora(event) {
    if (event.target.id === 'modal-suporte') fecharModalSuporte();
}

document.addEventListener('DOMContentLoaded', () => {
    buscarDadosDoRio();
    iniciarEscutaTempoRealMain();
    const interval = (window.CONFIG && window.CONFIG.POLLING_INTERVAL_MS) ? window.CONFIG.POLLING_INTERVAL_MS : 3000;
    setInterval(buscarDadosDoRio, interval);
});

window.aplicarLeituraNaInterface = aplicarLeituraNaInterface;
window.alternarAbaSensor = alternarAbaSensor;
window.exibirAlertaBloqueioDestino = exibirAlertaBloqueioDestino;
window.abrirModalSuporte = abrirModalSuporte;
window.fecharModalSuporte = fecharModalSuporte;
window.fecharModalSuporteFora = fecharModalSuporteFora;