/* ============================================================
   PESQUISA.JS - Sugestões e Autocompletar de Rotas (São Carlos / SP)
   ============================================================ */

let debounceTimer = null;

function buscarSugestoes(texto) {
    clearTimeout(debounceTimer);
    const containerSuggestions = document.getElementById('suggestions-box');
    
    if (!texto || texto.trim().length < 2) {
        if (containerSuggestions) containerSuggestions.style.display = 'none';
        return;
    }

    debounceTimer = setTimeout(async () => {
        const query = `${texto}, São Carlos, SP`;
        const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&q=${encodeURIComponent(query)}&limit=5`;

        try {
            const res = await fetch(url);
            const data = await res.json();

            if (data && data.length > 0) {
                const featuresFormatadas = data.map(item => ({
                    properties: {
                        name: item.name || item.display_name.split(',')[0],
                        region: item.address?.suburb || item.address?.road || 'São Carlos - SP'
                    },
                    geometry: {
                        coordinates: [parseFloat(item.lon), parseFloat(item.lat)]
                    }
                }));
                renderizarSugestoes(featuresFormatadas);
            } else {
                if (containerSuggestions) containerSuggestions.style.display = 'none';
            }
        } catch (err) {
            console.error('Erro ao buscar sugestões:', err);
        }
    }, 350);
}

function renderizarSugestoes(locais) {
    const containerSuggestions = document.getElementById('suggestions-box');
    if (!containerSuggestions) return;

    containerSuggestions.innerHTML = '';
    containerSuggestions.style.display = 'block';

    locais.slice(0, 5).forEach(local => {
        const name = local.properties.name || local.properties.label;
        const region = local.properties.region || local.properties.locality || 'São Carlos';
        const coords = local.geometry.coordinates;

        const item = document.createElement('div');
        item.className = 'suggestion-item';
        item.innerHTML = `
            <i class="fas fa-map-marker-alt"></i>
            <div class="suggestion-info">
                <span class="suggestion-title">${name}</span>
                <span class="suggestion-subtitle">${region}</span>
            </div>
        `;

        item.onclick = () => {
            const inputDestino = document.getElementById('destination');
            if (inputDestino) inputDestino.value = name;
            
            containerSuggestions.style.display = 'none';
            
            window.destinoAtualCoordenadas = coords;
            window.destinoTextoSelecionado = name;
            if (typeof window.processarRotaComSeguranca === 'function') {
                window.processarRotaComSeguranca(coords, name);
            }
        };

        containerSuggestions.appendChild(item);
    });
}

document.addEventListener('click', (e) => {
    const containerSuggestions = document.getElementById('suggestions-box');
    const inputDestino = document.getElementById('destination');
    
    if (containerSuggestions && e.target !== inputDestino && !containerSuggestions.contains(e.target)) {
        containerSuggestions.style.display = 'none';
    }
});

window.buscarSugestoes = buscarSugestoes;