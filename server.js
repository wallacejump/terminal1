const dgram = require('dgram');
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

// Configurações
const UDP_PORT = 8080;
const WEB_PORT = 3000;

// Estruturas de dados
const devices = new Map(); // ID do dispositivo -> informações do dispositivo
const logs = []; // Array de logs
const MAX_LOGS = 1000; // Máximo de logs mantidos em memória
let autoAckEnabled = true; // Configuração global para envio automático de ACK
const messageIdCounters = new Map(); // ID do dispositivo -> contador de mensagens

// Função para gerar próximo ID de mensagem para um dispositivo
function getNextMessageId(deviceId) {
    if (!messageIdCounters.has(deviceId)) {
        messageIdCounters.set(deviceId, 0x8000);
    }
    
    const currentId = messageIdCounters.get(deviceId);
    const nextId = currentId >= 0xFFFF ? 0x8000 : currentId + 1;
    messageIdCounters.set(deviceId, nextId);
    
    return currentId.toString(16).toUpperCase().padStart(4, '0');
}

// Classe para parsing e validação de mensagens XVM
class XVMParser {
    static calculateChecksum(data) {
        let calc = 0;
        for (let i = 0; i < data.length; i++) {
            if (data[i] === '*' && i > 0 && data[i-1] === ';') {
                break;
            }
            calc = calc ^ data.charCodeAt(i);
        }
        return calc.toString(16).toUpperCase().padStart(2, '0');
    }

    static parseMessage(message) {
        // Remove caracteres de início e fim
        if (!message.startsWith('>') || !message.includes('<')) {
            throw new Error('Formato de mensagem inválido');
        }

        const content = message.substring(1, message.lastIndexOf('<'));
        const parts = content.split(';');
        
        if (parts.length < 4) {
            throw new Error('Mensagem XVM incompleta');
        }

        const command = parts[0];
        const deviceIdPart = parts[1];
        const messageNumberPart = parts[2];
        const checksumPart = parts[3];

        // Extrair ID do dispositivo
        const deviceId = deviceIdPart.startsWith('ID=') ? deviceIdPart.substring(3) : null;
        if (!deviceId) {
            throw new Error('ID do dispositivo não encontrado');
        }

        // Extrair número da mensagem
        const messageNumber = messageNumberPart.startsWith('#') ? messageNumberPart.substring(1) : null;
        if (!messageNumber) {
            throw new Error('Número da mensagem não encontrado');
        }

        // Extrair e validar checksum
        const receivedChecksum = checksumPart.startsWith('*') ? checksumPart.substring(1) : null;
        if (!receivedChecksum) {
            throw new Error('Checksum não encontrado');
        }

        // Calcular checksum esperado
        const dataForChecksum = message.substring(0, message.lastIndexOf('*') + message.lastIndexOf(';') - message.lastIndexOf('*') + 1);
        const calculatedChecksum = this.calculateChecksum(dataForChecksum);

        if (receivedChecksum.toUpperCase() !== calculatedChecksum) {
            throw new Error(`Checksum inválido. Recebido: ${receivedChecksum}, Calculado: ${calculatedChecksum}`);
        }

        return {
            command,
            deviceId,
            messageNumber,
            checksum: receivedChecksum,
            rawMessage: message,
            timestamp: new Date()
        };
    }

    static createACK(deviceId, messageNumber) {
        const ackContent = `ACK;ID=${deviceId};#${messageNumber};`;
        const checksum = this.calculateChecksum(`>${ackContent}`);
        return `>${ackContent}*${checksum}<\r\n`;
    }

    static createCommand(command, deviceId, messageNumber = null) {
        // Usar número de mensagem fornecido ou gerar um novo
        if (!messageNumber) {
            messageNumber = getNextMessageId(deviceId);
        }
        const content = `${command};ID=${deviceId};#${messageNumber};`;
        const checksum = this.calculateChecksum(`>${content}`);
        return `>${content}*${checksum}<\r\n`;
    }
}

// Configurar servidor UDP
const udpServer = dgram.createSocket('udp4');

udpServer.on('error', (err) => {
    console.error(`Erro no servidor UDP: ${err}`);
    udpServer.close();
});

udpServer.on('message', (msg, rinfo) => {
    const messageStr = msg.toString();
    const timestamp = new Date();
    
    console.log(`[${timestamp.toISOString()}] Mensagem recebida de ${rinfo.address}:${rinfo.port}`);
    console.log(`Conteúdo: ${messageStr}`);

    try {
        const parsedMessage = XVMParser.parseMessage(messageStr.trim());
        
        // Atualizar informações do dispositivo
        devices.set(parsedMessage.deviceId, {
            id: parsedMessage.deviceId,
            ip: rinfo.address,
            port: rinfo.port,
            lastSeen: timestamp,
            lastMessage: parsedMessage.command
        });

        // Adicionar ao log
        const logEntry = {
            timestamp,
            deviceId: parsedMessage.deviceId,
            ip: rinfo.address,
            port: rinfo.port,
            command: parsedMessage.command,
            messageNumber: parsedMessage.messageNumber,
            rawMessage: messageStr,
            type: 'RECEIVED'
        };

        logs.unshift(logEntry);
        if (logs.length > MAX_LOGS) {
            logs.pop();
        }

        // Emitir para interface web
        io.emit('newLog', logEntry);
        io.emit('deviceUpdate', Array.from(devices.values()));

        // Enviar ACK se necessário e habilitado (mensagens de 0001 a 7FFF)
        const msgNum = parseInt(parsedMessage.messageNumber, 16);
        if (autoAckEnabled && msgNum >= 0x0001 && msgNum <= 0x7FFF) {
            const ackMessage = XVMParser.createACK(parsedMessage.deviceId, parsedMessage.messageNumber);
            
            udpServer.send(ackMessage, rinfo.port, rinfo.address, (err) => {
                if (err) {
                    console.error(`Erro ao enviar ACK: ${err}`);
                } else {
                    console.log(`ACK enviado para ${parsedMessage.deviceId}`);
                    
                    // Log do ACK enviado
                    const ackLogEntry = {
                        timestamp: new Date(),
                        deviceId: parsedMessage.deviceId,
                        ip: rinfo.address,
                        port: rinfo.port,
                        command: 'ACK',
                        messageNumber: parsedMessage.messageNumber,
                        rawMessage: ackMessage.trim(),
                        type: 'SENT'
                    };
                    
                    logs.unshift(ackLogEntry);
                    if (logs.length > MAX_LOGS) {
                        logs.pop();
                    }
                    
                    io.emit('newLog', ackLogEntry);
                }
            });
        } else if (!autoAckEnabled && msgNum >= 0x0001 && msgNum <= 0x7FFF) {
            console.log(`ACK não enviado para ${parsedMessage.deviceId} (ACK automático desabilitado)`);
        }

    } catch (error) {
        console.error(`Erro ao processar mensagem: ${error.message}`);
        
        // Log de erro
        const errorLogEntry = {
            timestamp,
            deviceId: 'UNKNOWN',
            ip: rinfo.address,
            port: rinfo.port,
            command: 'ERROR',
            messageNumber: '',
            rawMessage: messageStr,
            type: 'ERROR',
            error: error.message
        };
        
        logs.unshift(errorLogEntry);
        if (logs.length > MAX_LOGS) {
            logs.pop();
        }
        
        io.emit('newLog', errorLogEntry);
    }
});

udpServer.on('listening', () => {
    const address = udpServer.address();
    console.log(`Servidor UDP escutando em ${address.address}:${address.port}`);
});

// Configurar servidor web
const app = express();
const server = http.createServer(app);
const io = socketIo(server);

app.use(express.static('public'));
app.use(express.json());

// Rota principal
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// API para obter logs
app.get('/api/logs', (req, res) => {
    res.json(logs);
});

// API para obter dispositivos ativos (última hora)
app.get('/api/devices', (req, res) => {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const activeDevices = Array.from(devices.values()).filter(device => 
        device.lastSeen > oneHourAgo
    );
    res.json(activeDevices);
});

// API para obter configuração de ACK
app.get('/api/ack-config', (req, res) => {
    res.json({ autoAckEnabled });
});

// API para configurar ACK automático
app.post('/api/ack-config', (req, res) => {
    const { enabled } = req.body;
    
    if (typeof enabled !== 'boolean') {
        return res.status(400).json({ error: 'Parâmetro "enabled" deve ser boolean' });
    }
    
    autoAckEnabled = enabled;
    console.log(`ACK automático ${enabled ? 'habilitado' : 'desabilitado'}`);
    
    // Notificar todos os clientes sobre a mudança
    io.emit('ackConfigChanged', { autoAckEnabled });
    
    res.json({ success: true, autoAckEnabled });
});

// API para enviar comando
app.post('/api/command', (req, res) => {
    const { deviceId, command } = req.body;
    
    if (!deviceId || !command) {
        return res.status(400).json({ error: 'DeviceId e command são obrigatórios' });
    }

    const device = devices.get(deviceId);
    if (!device) {
        return res.status(404).json({ error: 'Dispositivo não encontrado' });
    }

    try {
        const messageNumber = getNextMessageId(deviceId);
        const xvmCommand = XVMParser.createCommand(command, deviceId, messageNumber);
        
        udpServer.send(xvmCommand, device.port, device.ip, (err) => {
            if (err) {
                console.error(`Erro ao enviar comando: ${err}`);
                res.status(500).json({ error: 'Erro ao enviar comando' });
            } else {
                console.log(`Comando enviado para ${deviceId}: ${command} (${messageNumber})`);
                
                // Log do comando enviado
                const commandLogEntry = {
                    timestamp: new Date(),
                    deviceId: deviceId,
                    ip: device.ip,
                    port: device.port,
                    command: command,
                    messageNumber: messageNumber,
                    rawMessage: xvmCommand.trim(),
                    type: 'SENT'
                };
                
                logs.unshift(commandLogEntry);
                if (logs.length > MAX_LOGS) {
                    logs.pop();
                }
                
                io.emit('newLog', commandLogEntry);
                res.json({ 
                    success: true, 
                    message: 'Comando enviado com sucesso',
                    messageNumber: messageNumber
                });
            }
        });
    } catch (error) {
        console.error(`Erro ao criar comando: ${error.message}`);
        res.status(400).json({ error: error.message });
    }
});

// Middleware para upload de arquivos
const multer = require('multer');
const upload = multer({ 
    dest: 'uploads/',
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// API para enviar firmware/script
app.post('/api/firmware', upload.single('script'), (req, res) => {
    const { deviceId } = req.body;
    const scriptFile = req.file;
    
    if (!deviceId) {
        return res.status(400).json({ error: 'DeviceId é obrigatório' });
    }
    
    if (!scriptFile) {
        return res.status(400).json({ error: 'Arquivo de script é obrigatório' });
    }

    const device = devices.get(deviceId);
    if (!device) {
        return res.status(404).json({ error: 'Dispositivo não encontrado' });
    }

    try {
        // Ler o arquivo de firmware
        const fs = require('fs');
        const scriptData = fs.readFileSync(scriptFile.path);
        
        // TODO: Implementar lógica específica para envio de firmware
        // Por agora, vamos simular o envio de um comando especial
        const messageNumber = getNextMessageId(deviceId);
        const firmwareCommand = `FIRMWARE_UPDATE:${scriptFile.originalname}:${scriptData.length}`;
        const xvmCommand = XVMParser.createCommand(firmwareCommand, deviceId, messageNumber);
        
        udpServer.send(xvmCommand, device.port, device.ip, (err) => {
            // Limpar arquivo temporário
            fs.unlinkSync(scriptFile.path);
            
            if (err) {
                console.error(`Erro ao enviar firmware: ${err}`);
                res.status(500).json({ error: 'Erro ao enviar firmware' });
            } else {
                console.log(`Firmware enviado para ${deviceId}: ${scriptFile.originalname} (${messageNumber})`);
                
                // Log do firmware enviado
                const firmwareLogEntry = {
                    timestamp: new Date(),
                    deviceId: deviceId,
                    ip: device.ip,
                    port: device.port,
                    command: `FIRMWARE: ${scriptFile.originalname} (${scriptData.length} bytes)`,
                    messageNumber: messageNumber,
                    rawMessage: xvmCommand.trim(),
                    type: 'SENT'
                };
                
                logs.unshift(firmwareLogEntry);
                if (logs.length > MAX_LOGS) {
                    logs.pop();
                }
                
                io.emit('newLog', firmwareLogEntry);
                res.json({ 
                    success: true, 
                    message: 'Firmware enviado com sucesso',
                    messageNumber: messageNumber,
                    fileSize: scriptData.length
                });
            }
        });
    } catch (error) {
        // Limpar arquivo temporário em caso de erro
        if (scriptFile && scriptFile.path) {
            const fs = require('fs');
            try {
                fs.unlinkSync(scriptFile.path);
            } catch (unlinkError) {
                console.error('Erro ao limpar arquivo temporário:', unlinkError);
            }
        }
        console.error(`Erro ao processar firmware: ${error.message}`);
        res.status(400).json({ error: error.message });
    }
});

// Socket.IO para comunicação em tempo real
io.on('connection', (socket) => {
    console.log('Cliente conectado via WebSocket');
    
    // Enviar dados iniciais
    socket.emit('initialLogs', logs.slice(0, 100)); // Últimos 100 logs
    
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const activeDevices = Array.from(devices.values()).filter(device => 
        device.lastSeen > oneHourAgo
    );
    socket.emit('deviceUpdate', activeDevices);
    
    // Enviar configuração atual de ACK
    socket.emit('ackConfigChanged', { autoAckEnabled });
    
    socket.on('disconnect', () => {
        console.log('Cliente desconectado');
    });
});

// Iniciar servidores
udpServer.bind(UDP_PORT, '0.0.0.0');
//udpServer.bind(UDP_PORT, '192.168.2.4');

server.listen(WEB_PORT, '0.0.0.0', () => {
    const os = require('os');
    const interfaces = os.networkInterfaces();
    let networkIPs = [];
    
    // Encontrar todos os IPs da rede local
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                // Aceitar IPs 192.168.x.x, 10.x.x.x, e 172.16-31.x.x
                if (iface.address.match(/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/)) {
                    networkIPs.push(iface.address);
                }
            }
        }
    }
    
    console.log(`Interface web disponível em http://localhost:${WEB_PORT}`);
    if (networkIPs.length > 0) {
        networkIPs.forEach(ip => {
            console.log(`Interface web acessível na rede em http://${ip}:${WEB_PORT}`);
        });
    } else {
        console.log(`Interface web acessível na rede em http://[SEU_IP]:${WEB_PORT}`);
    }
});

// Limpeza periódica de dispositivos inativos
setInterval(() => {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    for (const [deviceId, device] of devices.entries()) {
        if (device.lastSeen < oneHourAgo) {
            devices.delete(deviceId);
        }
    }
    
    // Atualizar lista de dispositivos na interface
    const activeDevices = Array.from(devices.values()).filter(device => 
        device.lastSeen > oneHourAgo
    );
    io.emit('deviceUpdate', activeDevices);
}, 5 * 60 * 1000); // A cada 5 minutos
