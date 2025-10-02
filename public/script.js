// Conectar ao servidor via WebSocket
const socket = io();

// Elementos DOM
const connectionStatus = document.getElementById('connectionStatus');
const deviceCount = document.getElementById('deviceCount');
const deviceList = document.getElementById('deviceList');
const logContainer = document.getElementById('logContainer');
const deviceSelect = document.getElementById('deviceSelect');
const commandInput = document.getElementById('commandInput');
const sendCommand = document.getElementById('sendCommand');
const clearLogs = document.getElementById('clearLogs');
const pauseLogs = document.getElementById('pauseLogs');
const logCount = document.querySelector('.log-count');
const autoAckEnabled = document.getElementById('autoAckEnabled');
const scrollToTop = document.getElementById('scrollToTop');
const scrollToBottom = document.getElementById('scrollToBottom');
const scrollIndicator = document.getElementById('scrollIndicator');
const scrollThumb = scrollIndicator.querySelector('.scroll-thumb');
const fileDeviceSelect = document.getElementById('fileDeviceSelect');
const commandFile = document.getElementById('commandFile');
const sendFileCommands = document.getElementById('sendFileCommands');
const stopFileCommands = document.getElementById('stopFileCommands');
const fileProgress = document.getElementById('fileProgress');
const progressFill = fileProgress.querySelector('.progress-fill');
const fileStatusText = document.getElementById('fileStatusText');

// Elementos dos radio buttons de tipo de comando
const commandTypeCommands = document.getElementById('commandTypeCommands');
const commandTypeScript = document.getElementById('commandTypeScript');
const commandsForm = document.getElementById('commandsForm');
const scriptForm = document.getElementById('scriptForm');

// Estado da aplicação
let devices = [];
let logs = [];
let selectedDevice = null;
let logsPaused = false;
let autoScroll = true;

// Controle de envio de arquivos
let fileCommands = [];
let fileSendingActive = false;
let currentCommandIndex = 0;
let messageIdCounters = new Map(); // ID -> contador de mensagens por dispositivo
let pendingResponses = new Map(); // messageId -> { timeout, resolve, reject, retryCount }
const RESPONSE_TIMEOUT = 4000; // 4 segundos
const MAX_RETRIES = 4;


// Formatação de data/hora
function formatTimestamp(timestamp) {
    const date = new Date(timestamp);
    return date.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });
}

// Formatação de tempo relativo
function formatRelativeTime(timestamp) {
    const now = new Date();
    const time = new Date(timestamp);
    const diffMs = now - time;
    const diffSecs = Math.floor(diffMs / 1000);
    const diffMins = Math.floor(diffSecs / 60);
    const diffHours = Math.floor(diffMins / 60);

    if (diffSecs < 60) {
        return `${diffSecs}s atrás`;
    } else if (diffMins < 60) {
        return `${diffMins}min atrás`;
    } else {
        return `${diffHours}h atrás`;
    }
}

// Atualizar status da conexão
function updateConnectionStatus(status) {
    connectionStatus.className = `status-${status}`;
    switch (status) {
        case 'connected':
            connectionStatus.textContent = '🟢 Conectado';
            break;
        case 'connecting':
            connectionStatus.textContent = '🟡 Conectando...';
            break;
        case 'disconnected':
            connectionStatus.textContent = '🔴 Desconectado';
            break;
    }
}

// Atualizar lista de dispositivos
function updateDeviceList() {
    deviceCount.textContent = `${devices.length} dispositivo${devices.length !== 1 ? 's' : ''} ativo${devices.length !== 1 ? 's' : ''}`;
    
    if (devices.length === 0) {
        deviceList.innerHTML = '<div class="no-devices">Nenhum dispositivo ativo</div>';
        deviceSelect.innerHTML = '<option value="">Selecione um dispositivo...</option>';
        sendCommand.disabled = true;
        return;
    }

    // Atualizar lista lateral
    deviceList.innerHTML = devices.map(device => `
        <div class="device-item ${selectedDevice === device.id ? 'selected' : ''}" 
             data-device-id="${device.id}"
             onclick="selectDevice('${device.id}')">
            <div class="device-id">📡 ${device.id}</div>
            <div class="device-connection">${device.ip}:${device.port}</div>
            <div class="device-last-seen">${formatRelativeTime(device.lastSeen)}</div>
        </div>
    `).join('');

    // Atualizar selects de comandos
    const currentValue = deviceSelect.value;
    const currentFileValue = fileDeviceSelect.value;
    
    const deviceOptions = '<option value="">Selecione um dispositivo...</option>' +
        devices.map(device => 
            `<option value="${device.id}">${device.id} (${device.ip})</option>`
        ).join('');
    
    deviceSelect.innerHTML = deviceOptions;
    deviceSelect.value = currentValue;
    
    fileDeviceSelect.innerHTML = deviceOptions;
    fileDeviceSelect.value = currentFileValue;
    
    updateSendButtonState();
    updateFileSendButtonState();
}

// Selecionar dispositivo
function selectDevice(deviceId) {
    selectedDevice = deviceId;
    deviceSelect.value = deviceId;
    updateDeviceList();
    updateSendButtonState();
}

// Atualizar estado do botão de envio
function updateSendButtonState() {
    const hasDevice = deviceSelect.value !== '';
    const hasCommand = commandInput.value.trim() !== '';
    sendCommand.disabled = !(hasDevice && hasCommand);
}

// Atualizar estado do botão de envio de arquivo
function updateFileSendButtonState() {
    const hasDevice = fileDeviceSelect.value !== '';
    const hasFile = commandFile.files.length > 0 && fileCommands.length > 0;
    sendFileCommands.disabled = !(hasDevice && hasFile) || fileSendingActive;
}

// Parser do arquivo de comandos
function parseCommandFile(fileContent) {
    const lines = fileContent.split('\n');
    const commands = [];
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        
        // Ignorar linhas vazias
        if (!line) {
            continue;
        }
        
        // Ignorar linhas que começam com comentário (incluindo comandos comentados)
        if (line.startsWith('//')) {
            continue;
        }
        
        // Procurar comandos entre > e < apenas se a linha não for comentário
        const matches = line.match(/>(.*?)</g);
        if (matches) {
            matches.forEach(match => {
                const command = match.slice(1, -1).trim(); // Remove > e <
                if (command) {
                    commands.push(command);
                }
            });
        }
    }
    
    return commands;
}

// Gerar próximo ID de mensagem para um dispositivo
function getNextMessageId(deviceId) {
    if (!messageIdCounters.has(deviceId)) {
        messageIdCounters.set(deviceId, 0x8000);
    }
    
    const currentId = messageIdCounters.get(deviceId);
    const nextId = currentId >= 0xFFFF ? 0x8000 : currentId + 1;
    messageIdCounters.set(deviceId, nextId);
    
    return currentId.toString(16).toUpperCase().padStart(4, '0');
}

// Atualizar progresso do arquivo
function updateFileProgress(current, total) {
    const percentage = (current / total) * 100;
    progressFill.style.width = `${percentage}%`;
    fileStatusText.textContent = `Enviando comando ${current + 1} de ${total}...`;
    fileStatusText.className = 'status-text processing';
}

// Enviar comando com aguardo de resposta
async function sendCommandWithResponse(deviceId, command, messageId, retryCount = 0) {
    return new Promise((resolve, reject) => {
        // Registrar aguardo de resposta
        pendingResponses.set(messageId, {
            resolve,
            reject,
            retryCount,
            timestamp: Date.now()
        });

        // Enviar comando
        fetch('/api/command', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ deviceId, command })
        })
        .then(response => response.json())
        .then(result => {
            if (!result.success) {
                throw new Error(result.error);
            }
            
            // Usar o messageNumber retornado pelo servidor
            const actualMessageId = result.messageNumber;
            
            // Atualizar o registro para usar o ID correto
            const pendingData = pendingResponses.get(messageId);
            if (pendingData) {
                pendingResponses.delete(messageId);
                pendingResponses.set(actualMessageId, pendingData);
            }
            
            // Configurar timeout
            const timeout = setTimeout(() => {
                const pending = pendingResponses.get(actualMessageId);
                if (pending) {
                    pendingResponses.delete(actualMessageId);
                    reject(new Error('Timeout aguardando resposta'));
                }
            }, RESPONSE_TIMEOUT);
            
            // Atualizar registro com timeout
            const pending = pendingResponses.get(actualMessageId);
            if (pending) {
                pending.timeout = timeout;
            }
        })
        .catch(error => {
            pendingResponses.delete(messageId);
            reject(error);
        });
    });
}

// Processar resposta recebida
function processReceivedResponse(logEntry) {
    // Verificar se é uma resposta (comando com R)
    if (logEntry.command.startsWith('R') && logEntry.messageNumber) {
        const messageId = logEntry.messageNumber;
        const pending = pendingResponses.get(messageId);
        
        if (pending) {
            clearTimeout(pending.timeout);
            pendingResponses.delete(messageId);
            pending.resolve(logEntry);
        }
    }
}

// Enviar próximo comando do arquivo
async function sendNextFileCommand() {
    if (!fileSendingActive || currentCommandIndex >= fileCommands.length) {
        finishFileSending();
        return;
    }

    const deviceId = fileDeviceSelect.value;
    const command = fileCommands[currentCommandIndex];
    const messageId = getNextMessageId(deviceId);
    
    updateFileProgress(currentCommandIndex, fileCommands.length);
    
    let success = false;
    let retryCount = 0;
    
    while (!success && retryCount < MAX_RETRIES && fileSendingActive) {
        try {
            await sendCommandWithResponse(deviceId, command, messageId, retryCount);
            success = true;
            currentCommandIndex++;
            
            // Aguardar um pouco antes do próximo comando
            setTimeout(() => {
                if (fileSendingActive) {
                    sendNextFileCommand();
                }
            }, 100);
            
        } catch (error) {
            retryCount++;
            console.log(`Tentativa ${retryCount} falhou para comando: ${command}`, error);
            
            if (retryCount >= MAX_RETRIES) {
                fileStatusText.textContent = `Falha ao enviar comando: ${command} (${error.message})`;
                fileStatusText.className = 'status-text error';
                stopFileSending();
                return;
            }
            
            // Aguardar antes da próxima tentativa
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
    }
}

// Iniciar envio de arquivo
async function startFileSending() {
    const deviceId = fileDeviceSelect.value;
    
    if (!deviceId || fileCommands.length === 0) {
        alert('Selecione um dispositivo e carregue um arquivo válido');
        return;
    }
    
    fileSendingActive = true;
    currentCommandIndex = 0;
    sendFileCommands.disabled = true;
    stopFileCommands.disabled = false;
    
    fileStatusText.textContent = `Iniciando envio de ${fileCommands.length} comandos...`;
    fileStatusText.className = 'status-text processing';
    
    sendNextFileCommand();
}

// Parar envio de arquivo
function stopFileSending() {
    fileSendingActive = false;
    sendFileCommands.disabled = false;
    stopFileCommands.disabled = true;
    
    // Limpar respostas pendentes
    for (const [messageId, pending] of pendingResponses.entries()) {
        clearTimeout(pending.timeout);
        pending.reject(new Error('Envio cancelado'));
    }
    pendingResponses.clear();
    
    if (currentCommandIndex >= fileCommands.length) {
        fileStatusText.textContent = `Envio concluído! ${fileCommands.length} comandos enviados.`;
        fileStatusText.className = 'status-text success';
        progressFill.style.width = '100%';
    } else {
        fileStatusText.textContent = `Envio interrompido. ${currentCommandIndex} de ${fileCommands.length} comandos enviados.`;
        fileStatusText.className = 'status-text error';
    }
}

// Finalizar envio de arquivo
function finishFileSending() {
    fileSendingActive = false;
    sendFileCommands.disabled = false;
    stopFileCommands.disabled = true;
    
    fileStatusText.textContent = `Envio concluído! ${fileCommands.length} comandos enviados com sucesso.`;
    fileStatusText.className = 'status-text success';
    progressFill.style.width = '100%';
}

// Adicionar log à interface
function addLogEntry(logEntry) {
    if (logsPaused) return;

    const logElement = document.createElement('div');
    logElement.className = `log-entry ${logEntry.type.toLowerCase()}`;
    
    // Formatar timestamp no padrão brasileiro
    const timestamp = new Date(logEntry.timestamp).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });

    // Formato: data/hora | ID | mensagem
    const logLine = `${timestamp} | ${logEntry.deviceId} | ${logEntry.rawMessage}`;

    logElement.innerHTML = `
        <div class="log-line">
            ${logLine}
        </div>
    `;

    // Adicionar ao final da lista (ordem crescente)
    const placeholder = logContainer.querySelector('.log-placeholder');
    if (placeholder) {
        placeholder.remove();
    }

    logContainer.appendChild(logElement);

    // Manter apenas os últimos 500 logs visíveis
    const logEntries = logContainer.querySelectorAll('.log-entry');
    if (logEntries.length > 500) {
        logEntries[0].remove(); // Remove o primeiro (mais antigo)
    }

    // Scroll automático para o final se estiver próximo do final
    if (autoScroll) {
        logContainer.scrollTop = logContainer.scrollHeight;
    }

    // Atualizar contador e indicador de scroll
    updateLogCount();
    setTimeout(updateScrollIndicator, 100);
}

// Atualizar contador de logs
function updateLogCount() {
    const count = logContainer.querySelectorAll('.log-entry').length;
    logCount.textContent = `${count} mensagem${count !== 1 ? 's' : ''}`;
}

// Enviar comando
async function sendCommandToDevice() {
    const deviceId = deviceSelect.value;
    const command = commandInput.value.trim();

    if (!deviceId || !command) {
        alert('Selecione um dispositivo e digite um comando');
        return;
    }

    try {
        sendCommand.disabled = true;
        sendCommand.textContent = 'Enviando...';

        const response = await fetch('/api/command', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ deviceId, command })
        });

        const result = await response.json();

        if (response.ok) {
            commandInput.value = '';
            console.log('Comando enviado com sucesso:', result.message);
        } else {
            alert(`Erro ao enviar comando: ${result.error}`);
        }
    } catch (error) {
        console.error('Erro ao enviar comando:', error);
        alert('Erro de comunicação com o servidor');
    } finally {
        sendCommand.disabled = false;
        sendCommand.textContent = 'Enviar';
        updateSendButtonState();
    }
}

// Limpar logs
function clearLogEntries() {
    logContainer.innerHTML = '<div class="log-placeholder">Logs limpos...</div>';
    updateLogCount();
}

// Pausar/despausar logs
function toggleLogsPause() {
    logsPaused = !logsPaused;
    pauseLogs.textContent = logsPaused ? 'Continuar' : 'Pausar';
    pauseLogs.style.background = logsPaused ? '#fed7d7' : '#f7fafc';
}

// Alternar configuração de ACK automático
async function toggleAutoAck() {
    const enabled = autoAckEnabled.checked;
    
    try {
        const response = await fetch('/api/ack-config', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ enabled })
        });

        const result = await response.json();

        if (response.ok) {
            console.log(`ACK automático ${enabled ? 'habilitado' : 'desabilitado'}`);
            
            // Feedback visual
            const label = autoAckEnabled.parentElement;
            label.style.opacity = '0.7';
            setTimeout(() => {
                label.style.opacity = '1';
            }, 200);
        } else {
            alert(`Erro ao alterar configuração: ${result.error}`);
            // Reverter checkbox em caso de erro
            autoAckEnabled.checked = !enabled;
        }
    } catch (error) {
        console.error('Erro ao alterar configuração de ACK:', error);
        alert('Erro de comunicação com o servidor');
        // Reverter checkbox em caso de erro
        autoAckEnabled.checked = !enabled;
    }
}

// Scroll para o topo dos logs (mais antigos)
function scrollLogsToTop() {
    logContainer.scrollTo({
        top: 0,
        behavior: 'smooth'
    });
    autoScroll = false;
}

// Scroll para o final dos logs (mais novos)
function scrollLogsToBottom() {
    logContainer.scrollTo({
        top: logContainer.scrollHeight,
        behavior: 'smooth'
    });
    autoScroll = true;
}

// Event listeners
deviceSelect.addEventListener('change', updateSendButtonState);
commandInput.addEventListener('input', updateSendButtonState);
commandInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !sendCommand.disabled) {
        sendCommandToDevice();
    }
});

sendCommand.addEventListener('click', sendCommandToDevice);
clearLogs.addEventListener('click', clearLogEntries);
pauseLogs.addEventListener('click', toggleLogsPause);
autoAckEnabled.addEventListener('change', toggleAutoAck);
scrollToTop.addEventListener('click', scrollLogsToTop);
scrollToBottom.addEventListener('click', scrollLogsToBottom);

// Manipular seleção de arquivo
function handleFileSelect(event) {
    const file = event.target.files[0];
    
    if (!file) {
        fileCommands = [];
        fileStatusText.textContent = 'Nenhum arquivo selecionado';
        fileStatusText.className = 'status-text';
        progressFill.style.width = '0%';
        updateFileSendButtonState();
        return;
    }
    
    if (!file.name.toLowerCase().endsWith('.txt')) {
        alert('Por favor, selecione um arquivo .txt');
        commandFile.value = '';
        return;
    }
    
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const commands = parseCommandFile(e.target.result);
            fileCommands = commands;
            
            if (commands.length === 0) {
                fileStatusText.textContent = 'Nenhum comando válido encontrado no arquivo';
                fileStatusText.className = 'status-text error';
            } else {
                fileStatusText.textContent = `${commands.length} comando${commands.length !== 1 ? 's' : ''} carregado${commands.length !== 1 ? 's' : ''} do arquivo`;
                fileStatusText.className = 'status-text success';
            }
            progressFill.style.width = '0%';
            updateFileSendButtonState();
        } catch (error) {
            fileStatusText.textContent = `Erro ao processar arquivo: ${error.message}`;
            fileStatusText.className = 'status-text error';
            fileCommands = [];
            updateFileSendButtonState();
        }
    };
    
    reader.readAsText(file);
}

// Event listeners para envio de arquivo
fileDeviceSelect.addEventListener('change', updateFileSendButtonState);
commandFile.addEventListener('change', handleFileSelect);
sendFileCommands.addEventListener('click', startFileSending);
stopFileCommands.addEventListener('click', stopFileSending);

// Event listeners para tipo de comando
commandTypeCommands.addEventListener('change', handleCommandTypeChange);
commandTypeScript.addEventListener('change', handleCommandTypeChange);

// Atualizar indicador de scroll
function updateScrollIndicator() {
    const { scrollTop, scrollHeight, clientHeight } = logContainer;
    
    if (scrollHeight <= clientHeight) {
        scrollIndicator.style.opacity = '0';
        return;
    }
    
    scrollIndicator.style.opacity = '1';
    
    // Calcular posição e tamanho do thumb
    const scrollPercentage = scrollTop / (scrollHeight - clientHeight);
    const thumbHeight = Math.max((clientHeight / scrollHeight) * 100, 5);
    const thumbPosition = scrollPercentage * (100 - thumbHeight);
    
    scrollThumb.style.height = `${thumbHeight}%`;
    scrollThumb.style.transform = `translateY(${thumbPosition * (scrollIndicator.clientHeight - scrollThumb.clientHeight) / 100}px)`;
}

// Detectar scroll manual e atualizar controles
logContainer.addEventListener('scroll', () => {
    const { scrollTop, scrollHeight, clientHeight } = logContainer;
    
    // Auto scroll está ativo quando está no final (novos logs aparecem no final)
    autoScroll = scrollTop >= scrollHeight - clientHeight - 10;
    
    // Atualizar aparência dos botões baseado na posição
    if (scrollTop === 0) {
        scrollToTop.style.opacity = '0.5';
        scrollToTop.style.cursor = 'default';
    } else {
        scrollToTop.style.opacity = '1';
        scrollToTop.style.cursor = 'pointer';
    }
    
    if (scrollTop >= scrollHeight - clientHeight - 10) {
        scrollToBottom.style.opacity = '0.5';
        scrollToBottom.style.cursor = 'default';
    } else {
        scrollToBottom.style.opacity = '1';
        scrollToBottom.style.cursor = 'pointer';
    }
    
    // Atualizar indicador
    updateScrollIndicator();
});

// Socket.IO event listeners
socket.on('connect', () => {
    console.log('Conectado ao servidor');
    updateConnectionStatus('connected');
});

socket.on('disconnect', () => {
    console.log('Desconectado do servidor');
    updateConnectionStatus('disconnected');
});

socket.on('initialLogs', (initialLogs) => {
    console.log('Logs iniciais recebidos:', initialLogs.length);
    // Inverter a ordem para mostrar mais antigos primeiro
    logs = initialLogs.reverse();
    
    // Limpar container e adicionar logs
    logContainer.innerHTML = '';
    
    if (logs.length === 0) {
        logContainer.innerHTML = '<div class="log-placeholder">Nenhum log disponível</div>';
    } else {
        // Adicionar logs em ordem crescente (mais antigos primeiro)
        logs.forEach(logEntry => {
            const logElement = document.createElement('div');
            logElement.className = `log-entry ${logEntry.type.toLowerCase()}`;
            
            // Formatar timestamp no padrão brasileiro
            const timestamp = new Date(logEntry.timestamp).toLocaleString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false
            });

            // Formato: data/hora | ID | mensagem
            const logLine = `${timestamp} | ${logEntry.deviceId} | ${logEntry.rawMessage}`;

            logElement.innerHTML = `
                <div class="log-line">
                    ${logLine}
                </div>
            `;
            
            logContainer.appendChild(logElement);
        });
        
        // Auto-scroll para o final (logs mais recentes)
        setTimeout(() => {
            logContainer.scrollTop = logContainer.scrollHeight;
            autoScroll = true;
        }, 100);
    }
    
    updateLogCount();
});

socket.on('newLog', (logEntry) => {
    console.log('Novo log recebido:', logEntry);
    logs.push(logEntry); // Adicionar ao final para manter ordem crescente
    addLogEntry(logEntry);
    
    // Processar resposta se estiver aguardando
    if (fileSendingActive) {
        processReceivedResponse(logEntry);
    }
});

socket.on('deviceUpdate', (deviceList) => {
    console.log('Lista de dispositivos atualizada:', deviceList);
    devices = deviceList.sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen));
    updateDeviceList();
});

socket.on('ackConfigChanged', (config) => {
    console.log('Configuração de ACK atualizada:', config);
    autoAckEnabled.checked = config.autoAckEnabled;
});

// Atualizar tempo relativo a cada minuto
setInterval(() => {
    updateDeviceList();
}, 60000);

// Funções da seção de comandos

// Alternar entre formulários de comandos e script
function handleCommandTypeChange() {
    if (commandTypeCommands.checked) {
        commandsForm.style.display = 'block';
        scriptForm.style.display = 'none';
    } else if (commandTypeScript.checked) {
        commandsForm.style.display = 'none';
        scriptForm.style.display = 'block';
    }
}


// Inicialização
updateConnectionStatus('connecting');
updateLogCount();
