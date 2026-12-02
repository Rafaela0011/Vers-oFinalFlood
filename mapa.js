/* ============================================================
   MAPA.JS - Gestão do Mapa, Geolocalização e Rotas Secas (FloodPath)
   ============================================================ */

let pontoOrigem = (window.CONFIG && window.CONFIG.PONTO_ORIGEM_PADRAO) ? [...window.CONFIG.PONTO_ORIGEM_PADRAO] : [-47.8972, -22.0233];

const COORDS_CRISTO = (window.CONFIG && window.CONFIG.COORDS_CRISTO) ? window.CONFIG.COORDS_CRISTO : [-47.9122, -22.0171];
const COORDS_SESC   = (window.CONFIG && window.CONFIG.COORDS_SESC) ? window.CONFIG.COORDS_SESC : [-47.9058, -22.0167];

const RAIO_BLOQUEIO_METROS = 120;

let coordsOrigemOverlay = ol.proj.fromLonLat(pontoOrigem);
const coordsCristoOverlay = ol.proj.fromLonLat(COORDS_CRISTO);
const coordsSescOverlay   = ol.proj.fromLonLat(COORDS_SESC);

const destinosFixos = {
    'shopping': [-47.9150, -22.0175],
    'shopping_desvio': [-47.9168, -22.0152],
    'cristo': COORDS_CRISTO,
    'sesc': COORDS_SESC
};

window.destinoAtualCoordenadas = null;
window.destinoTextoSelecionado = "";
window.rotasCalculadas = [];

const vetorSource = new ol.source.Vector();
const vetorLayer = new ol.layer.Vector({
    source: vetorSource,
    style: new ol.style.Style({
        stroke: new ol.style.Stroke({ color: '#3b82f6', width: 6 })
    })
});

const map = new ol.Map({
    target: 'map-container',
    layers: [
        new ol.layer.Tile({ source: new ol.source.OSM() }),
        vetorLayer
    ],
    view: new ol.View({
        center: coordsOrigemOverlay,
        zoom: 14
    })
});

let overlayUser = null;
const elUser = document.getElementById('overlay-user');
if (elUser) {
    overlayUser = new ol.Overlay({ element: elUser, position: coordsOrigemOverlay, positioning: 'center-center' });
    map.addOverlay(overlayUser);
}

const elBloqueio = document.getElementById('overlay-bloqueio');
if (elBloqueio) {
    map.addOverlay(new ol.Overlay({ element: elBloqueio, position: coordsCristoOverlay, positioning: 'center-center' }));
}

const elSubindo = document.getElementById('overlay-subindo');
if (elSubindo) {
    map.addOverlay(new ol.Overlay({ element: elSubindo, position: coordsSescOverlay, positioning: 'center-center' }));
}

const elDestino = document.getElementById('overlay-destino');
let overlayDestino = null;

if (elDestino) {
    overlayDestino = new ol.Overlay({ 
        element: elDestino, 
        positioning: 'center-center' 
    });
    map.addOverlay(overlayDestino);
}

function capturarGPSUtilizador() {
    if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(
            (posicao) => {
                pontoOrigem = [posicao.coords.longitude, posicao.coords.latitude];
                coordsOrigemOverlay = ol.proj.fromLonLat(pontoOrigem);
                
                if (overlayUser) {
                    overlayUser.setPosition(coordsOrigemOverlay);
                }
                map.getView().animate({ center: coordsOrigemOverlay, zoom: 15, duration: 1000 });
            },
            (erro) => {
                console.warn("GPS indisponível ou negado. A utilizar localização padrão de São Carlos:", erro.message);
            },
            { enableHighAccuracy: true, timeout: 6000 }
        );
    }
}

function calcularDistanciaMetros(coords1, coords2) {
    const R = 6371e3;
    const rad = Math.PI / 180;
    const dLat = (coords2[1] - coords1[1]) * rad;
    const dLon = (coords2[0] - coords1[0]) * rad;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(coords1[1] * rad) * Math.cos(coords2[1] * rad) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function rotaPassaNaAreaAlagada(coordenadasRota, pontoBloqueio, raioMetros) {
    if (!Array.isArray(coordenadasRota) || coordenadasRota.length === 0) return false;
    
    for (let i = 0; i < coordenadasRota.length; i++) {
        if (calcularDistanciaMetros(coordenadasRota[i], pontoBloqueio) <= raioMetros) {
            return true;
        }
        if (i < coordenadasRota.length - 1) {
            for (const frac of [0.2, 0.4, 0.6, 0.8]) {
                const interp = [
                    coordenadasRota[i][0] + (coordenadasRota[i + 1][0] - coordenadasRota[i][0]) * frac,
                    coordenadasRota[i][1] + (coordenadasRota[i + 1][1] - coordenadasRota[i][1]) * frac
                ];
                if (calcularDistanciaMetros(interp, pontoBloqueio) <= raioMetros) {
                    return true;
                }
            }
        }
    }
    return false;
}

function isRotaSegura(rotaOSRM, desviarP1, desviarP2) {
    const coords = rotaOSRM.geometry.coordinates;
    if (desviarP1 && rotaPassaNaAreaAlagada(coords, COORDS_CRISTO, RAIO_BLOQUEIO_METROS)) return false;
    if (desviarP2 && rotaPassaNaAreaAlagada(coords, COORDS_SESC, RAIO_BLOQUEIO_METROS)) return false;
    return true;
}

async function tracarR() {
    if (window.VozNavegacao && typeof window.VozNavegacao.desbloquearAudio === 'function') {
        window.VozNavegacao.desbloquearAudio();
    }

    const inputDestino = document.getElementById('destination') || document.querySelector('input[type="text"]');
    let enderecoDigitado = inputDestino ? inputDestino.value.trim() : '';

    if (!enderecoDigitado) {
        if (typeof window.exibirAlertaBloqueioDestino === 'function') {
            window.exibirAlertaBloqueioDestino('Por favor, digite um endereço de destino!', 'atencao', 'CAMPO VAZIO');
        } else {
            alert('Por favor, digite um endereço de destino!');
        }
        return;
    }

    const buscaMin = enderecoDigitado.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    let destinoCoordenadas = null;
    let nomePontoDetectado = "";

    if (buscaMin.includes('cristo') || buscaMin.includes('rotatoria do cristo')) {
        destinoCoordenadas = COORDS_CRISTO;
        nomePontoDetectado = "Rotatória do Cristo";
    } else if (buscaMin.includes('sesc')) {
        destinoCoordenadas = COORDS_SESC;
        nomePontoDetectado = "SESC São Carlos";
    } else if (buscaMin.includes('shopping') || buscaMin.includes('iguatemi')) {
        destinoCoordenadas = destinosFixos['shopping'];
        nomePontoDetectado = "Shopping Iguatemi";
    } else {
        if (window.destinoAtualCoordenadas && window.destinoTextoSelecionado === enderecoDigitado) {
            destinoCoordenadas = window.destinoAtualCoordenadas;
        } else {
            destinoCoordenadas = await buscarCoordenadasPorEndereco(enderecoDigitado);
        }
    }

    if (!destinoCoordenadas) {
        if (typeof window.exibirAlertaBloqueioDestino === 'function') {
            window.exibirAlertaBloqueioDestino('Endereço não encontrado. Verifique o nome e tente novamente.', 'atencao', 'LOCAL NÃO ENCONTRADO');
        } else {
            alert('Endereço não encontrado. Verifique o nome e tente novamente.');
        }
        return;
    }

    window.destinoAtualCoordenadas = destinoCoordenadas;
    processarRotaComSeguranca(destinoCoordenadas, nomePontoDetectado);
}

function processarRotaComSeguranca(coordsDestino, nomePonto) {
    const statusS1 = window.statusSensor01 || 'NORMAL';
    const statusS2 = window.statusSensor02 || 'NORMAL';

    const s1Afetado = (statusS1 === 'ATENÇÃO' || statusS1 === 'CRÍTICO');
    const s2Afetado = (statusS2 === 'ATENÇÃO' || statusS2 === 'CRÍTICO');

    const distCristo = calcularDistanciaMetros(coordsDestino, COORDS_CRISTO);
    const distSesc   = calcularDistanciaMetros(coordsDestino, COORDS_SESC);

    if (s1Afetado && (distCristo <= RAIO_BLOQUEIO_METROS || nomePonto === "Rotatória do Cristo")) {
        limparRotaEMarcadores();

        let mensagem = statusS1 === 'CRÍTICO' 
            ? 'A Rotatória do Cristo está inundada. Rota bloqueada para a sua segurança!'
            : 'A Rotatória do Cristo está com o nível de água a subir. Tenha atenção!';

        if (typeof window.exibirAlertaBloqueioDestino === 'function') {
            window.exibirAlertaBloqueioDestino(mensagem, statusS1 === 'CRÍTICO' ? 'critico' : 'atencao');
        }
        if (window.VozNavegacao && typeof window.VozNavegacao.falar === 'function') {
            window.VozNavegacao.falar(mensagem);
        }
        return;
    }

    if (s2Afetado && (distSesc <= RAIO_BLOQUEIO_METROS || nomePonto === "SESC São Carlos")) {
        limparRotaEMarcadores();

        let mensagem = statusS2 === 'CRÍTICO' 
            ? 'A região do SESC São Carlos está inundada. Rota bloqueada para a sua segurança!'
            : 'A região do SESC São Carlos está com o nível de água a subir. Tenha atenção!';

        if (typeof window.exibirAlertaBloqueioDestino === 'function') {
            window.exibirAlertaBloqueioDestino(mensagem, statusS2 === 'CRÍTICO' ? 'critico' : 'atencao');
        }
        if (window.VozNavegacao && typeof window.VozNavegacao.falar === 'function') {
            window.VozNavegacao.falar(mensagem);
        }
        return;
    }

    let destinoFinal = coordsDestino;
    const distParaShopping = calcularDistanciaMetros(coordsDestino, destinosFixos['shopping']);
    if (s1Afetado && (nomePonto === "Shopping Iguatemi" || distParaShopping < 250)) {
        destinoFinal = destinosFixos['shopping_desvio'];
    }

    buscarRotaNaAPI(pontoOrigem, destinoFinal, s1Afetado, s2Afetado);
}

function limparRotaEMarcadores() {
    vetorSource.clear();
    const elDestino = document.getElementById('overlay-destino');
    if (elDestino) elDestino.style.display = 'none';
    
    const container = document.getElementById('painel-rotas');
    if (container) container.remove();

    if (window.VozNavegacao && typeof window.VozNavegacao.parar === 'function') {
        window.VozNavegacao.parar();
    }
}

function recalcularRotaAtiva() {
    if (window.destinoAtualCoordenadas) {
        processarRotaComSeguranca(window.destinoAtualCoordenadas, "");
    }
}

async function buscarCoordenadasPorEndereco(texto) {
    const query = `${texto}, São Carlos, SP, Brasil`;
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`;
    try {
        const resposta = await fetch(url);
        if (!resposta.ok) return null;
        const dados = await resposta.json();
        if (dados && dados.length > 0) {
            return [parseFloat(dados[0].lon), parseFloat(dados[0].lat)];
        }
        return null;
    } catch (err) {
        console.warn("Erro ao pesquisar endereço:", err);
        return null;
    }
}

function traduzirManobraOSRM(step) {
    const tipo = step.maneuver?.type || '';
    const mod = step.maneuver?.modifier || '';
    const rua = (step.name && step.name !== '-') ? ` na ${step.name}` : '';

    if (tipo === 'depart') return `Siga${rua}`;
    if (tipo === 'arrive') return `Você chegou ao seu destino`;
    if (tipo === 'roundabout' || tipo === 'rotary') return `Entre na rotatória e pegue a saída${rua}`;

    if (mod.includes('left')) return `Vire à esquerda${rua}`;
    if (mod.includes('right')) return `Vire à direita${rua}`;
    if (mod.includes('uturn')) return `Faça o retorno${rua}`;

    return `Continue em frente${rua}`;
}

function converterOSRMParaGeoJSON(rotasOSRM) {
    return rotasOSRM.map(rota => {
        const todosSteps = rota.legs.flatMap(leg => 
            leg.steps.map(step => ({
                distance: step.distance,
                name: step.name || 'Via local',
                instruction: traduzirManobraOSRM(step),
                location: step.maneuver ? step.maneuver.location : null
            }))
        );

        return {
            type: "Feature",
            geometry: rota.geometry,
            properties: {
                summary: {
                    duration: rota.duration,
                    distance: rota.distance
                },
                segments: [{
                    distance: rota.distance,
                    duration: rota.duration,
                    steps: todosSteps
                }]
            }
        };
    });
}

function obterViaPrincipal(feature, index) {
    const steps = feature.properties.segments[0]?.steps || [];
    let maiorDist = 0;
    let nomeVia = '';

    for (const s of steps) {
        if (s.name && s.name !== '-' && s.name !== 'Via local' && s.distance > maiorDist) {
            maiorDist = s.distance;
            nomeVia = s.name;
        }
    }
    return nomeVia || `Opção ${index + 1}`;
}

function assinaturaRota(rotaOSRM) {
    const coords = rotaOSRM.geometry.coordinates;
    const q1 = coords[Math.floor(coords.length * 0.25)] || [0, 0];
    const q2 = coords[Math.floor(coords.length * 0.50)] || [0, 0];
    const q3 = coords[Math.floor(coords.length * 0.75)] || [0, 0];
    return `${q1[0].toFixed(3)},${q1[1].toFixed(3)}|${q2[0].toFixed(3)},${q2[1].toFixed(3)}|${q3[0].toFixed(3)},${q3[1].toFixed(3)}`;
}

async function buscarRotaNaAPI(origem, destino, desviarP1, desviarP2) {
    const urlPrincipal = `https://router.project-osrm.org/route/v1/driving/${origem[0]},${origem[1]};${destino[0]},${destino[1]}?overview=full&geometries=geojson&steps=true&alternatives=3`;

    try {
        const resposta = await fetch(urlPrincipal);
        if (!resposta.ok) throw new Error(`Status ${resposta.status}`);
        
        const resultado = await resposta.json();

        if (!resultado.routes || resultado.routes.length === 0) {
            limparRotaEMarcadores();
            if (typeof window.exibirAlertaBloqueioDestino === 'function') {
                window.exibirAlertaBloqueioDestino('Não foi possível calcular uma rota para este destino.');
            }
            return;
        }

        let rotasValidas = resultado.routes.filter(rota => isRotaSegura(rota, desviarP1, desviarP2));

        const corredoresAlternativos = [
            [[-47.9012, -22.0126], [-47.9095, -22.0118], [-47.9154, -22.0145]],
            [[-47.8935, -22.0165], [-47.9095, -22.0118], [-47.9154, -22.0145]],
            [[-47.9045, -22.0085], [-47.9154, -22.0145]],
            [[-47.9025, -22.0275]],
            [[-47.9050, -22.0290], [-47.9210, -22.0185]],
            [[-47.8895, -22.0140], [-47.9095, -22.0118], [-47.9154, -22.0145]]
        ];

        const promessasDesvio = corredoresAlternativos.map(async (waypoints) => {
            const coordsStr = [origem, ...waypoints, destino]
                .map(c => `${c[0]},${c[1]}`)
                .join(';');
            
            const urlDesvio = `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&steps=true`;
            try {
                const respDesvio = await fetch(urlDesvio);
                if (!respDesvio.ok) return [];
                const resDesvio = await respDesvio.json();
                if (resDesvio.routes && resDesvio.routes.length > 0) {
                    return resDesvio.routes.filter(r => isRotaSegura(r, desviarP1, desviarP2));
                }
            } catch (e) {
                return [];
            }
            return [];
        });

        const resultadosDesvios = await Promise.all(promessasDesvio);
        resultadosDesvios.forEach(lista => rotasValidas.push(...lista));

        if (rotasValidas.length > 0) {
            rotasValidas.sort((a, b) => a.duration - b.duration);

            const rotasUnicas = [];
            const assinaturasVistas = new Set();

            for (const rota of rotasValidas) {
                const sig = assinaturaRota(rota);
                if (!assinaturasVistas.has(sig)) {
                    assinaturasVistas.add(sig);
                    rotasUnicas.push(rota);
                }
                if (rotasUnicas.length >= 3) break;
            }

            if (rotasUnicas.length < 3) {
                for (const rota of rotasValidas) {
                    const jaExiste = rotasUnicas.some(ex => Math.abs(ex.distance - rota.distance) < 40);
                    if (!jaExiste) {
                        rotasUnicas.push(rota);
                    }
                    if (rotasUnicas.length >= 3) break;
                }
            }

            const featuresConvertidas = converterOSRMParaGeoJSON(rotasUnicas);
            window.rotasCalculadas = featuresConvertidas;
            exibirRotaSelecionada(0, destino);
            renderizarPainelRotas(featuresConvertidas, destino);
        } else {
            limparRotaEMarcadores();
            const msgErro = 'Todas as vias de acesso para este destino cruzam áreas alagadas no momento. Rota bloqueada por segurança!';
            if (typeof window.exibirAlertaBloqueioDestino === 'function') {
                window.exibirAlertaBloqueioDestino(msgErro, 'critico', 'ACESSO BLOQUEADO');
            }
            if (window.VozNavegacao && typeof window.VozNavegacao.falar === 'function') {
                window.VozNavegacao.falar(msgErro);
            }
        }
    } catch (err) {
        console.error('Erro na API de Rotas:', err);
        limparRotaEMarcadores();
        if (typeof window.exibirAlertaBloqueioDestino === 'function') {
            window.exibirAlertaBloqueioDestino('Serviço de rotas indisponível no momento. Verifique a sua ligação.');
        }
    }
}

function exibirRotaSelecionada(index, destino) {
    const featureRota = window.rotasCalculadas[index];
    if (!featureRota) return;

    vetorSource.clear();

    const format = new ol.format.GeoJSON();
    const rotaGeoJSON = format.readFeature(featureRota, {
        dataProjection: 'EPSG:4326',
        featureProjection: 'EPSG:3857'
    });
    vetorSource.addFeature(rotaGeoJSON);

    if (overlayDestino && elDestino) {
        const coordsDestinoProj = ol.proj.fromLonLat(destino);
        overlayDestino.setPosition(coordsDestinoProj);
        elDestino.style.display = 'flex';
        
        const labelDestino = document.getElementById('label-destino');
        if (labelDestino) {
            const inputVal = document.getElementById('destination')?.value;
            labelDestino.innerText = inputVal ? inputVal.toUpperCase() : 'DESTINO FINAL';
        }
    }

    map.getView().fit(vetorSource.getExtent(), { padding: [60, 60, 60, 60], duration: 800 });

    if (window.VozNavegacao && featureRota.properties.segments) {
        const segmento = featureRota.properties.segments[0];
        window.VozNavegacao.iniciarRota(segmento);
    }
}

function renderizarPainelRotas(features, destino) {
    let container = document.getElementById('painel-rotas');
    
    if (!container) {
        container = document.createElement('section');
        container.id = 'painel-rotas';
        container.className = 'card card-rotas-sidebar';
        
        const sidebar = document.querySelector('.sidebar');
        if (sidebar) {
            sidebar.insertBefore(container, sidebar.firstChild);
        } else {
            document.body.appendChild(container);
        }
    }

    container.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'card-header';
    header.style.marginBottom = '12px';
    header.innerHTML = `
        <div class="icon-box-blue"><i class="fas fa-route"></i></div>
        <h2 style="font-size: 1rem; font-weight: 800; color: var(--navy-blue);">Selecione a Rota</h2>
    `;
    container.appendChild(header);

    const listaDiv = document.createElement('div');
    listaDiv.className = 'lista-rotas-wrapper';

    features.forEach((feature, index) => {
        const prop = feature.properties.summary;
        const tempoMin = Math.max(1, Math.round(prop.duration / 60));
        const distanciaKm = (prop.distance / 1000).toFixed(1);
        const viaPrincipal = obterViaPrincipal(feature, index);
        const eMelhorRota = index === 0;

        const card = document.createElement('div');
        card.className = `card-rota-item ${eMelhorRota ? 'active' : ''}`;
        card.innerHTML = `
            <div class="rota-indicador"></div>
            <div class="rota-icone">
                <i class="fas fa-car"></i>
            </div>
            <div class="rota-detalhes">
                <div class="via-nome">via ${viaPrincipal}</div>
                ${eMelhorRota ? '<div class="sub-tag">Melhor rota, sem alagamentos</div>' : ''}
                <div class="btn-acoes">
                    <button type="button" class="btn-detalhes-link">Iniciar Rota</button>
                </div>
            </div>
            <div class="rota-metricas">
                <span class="tempo-estimado">${tempoMin} min</span>
                <span class="distancia-km">${distanciaKm} km</span>
            </div>
        `;

        card.onclick = () => {
            if (typeof window.exibirRotaSelecionada === 'function') {
                window.exibirRotaSelecionada(index, destino);
            }
            container.remove();
        };

        listaDiv.appendChild(card);
    });

    container.appendChild(listaDiv);
}

function toggleFullscreen() {
    const mapElement = document.getElementById('map-container');
    const btnIcon = document.querySelector('#btn-fullscreen i');
    if (!document.fullscreenElement) {
        if (mapElement.requestFullscreen) mapElement.requestFullscreen();
        if (btnIcon) btnIcon.className = 'fas fa-compress';
    } else {
        if (document.exitFullscreen) document.exitFullscreen();
        if (btnIcon) btnIcon.className = 'fas fa-expand';
    }
}

document.addEventListener('fullscreenchange', () => setTimeout(() => map.updateSize(), 200));

window.tracarR = tracarR;
window.recalcularRotaAtiva = recalcularRotaAtiva;
window.processarRotaComSeguranca = processarRotaComSeguranca;
window.exibirRotaSelecionada = exibirRotaSelecionada;
window.toggleFullscreen = toggleFullscreen;
window.calcularDistanciaMetros = calcularDistanciaMetros;

document.addEventListener('DOMContentLoaded', () => {
    capturarGPSUtilizador();

    const inputDestino = document.getElementById('destination') || document.querySelector('input[type="text"]');
    if (inputDestino) {
        inputDestino.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') tracarR();
        });
    }
});