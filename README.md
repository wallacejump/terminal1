# 🔗 IP Terminal - Sistema de Telemetria VIRLOC

Sistema de comunicação UDP para equipamentos de telemetria usando protocolo XVM da Newtec. Permite configuração remota de dispositivos VIRLOC através de comandos enviados pela interface web.

## 📋 Características

- **Servidor UDP** para recebimento de mensagens dos equipamentos
- **Parser completo do protocolo XVM** com validação de checksum
- **Envio automático de ACK** para mensagens dos dispositivos
- **Interface web em tempo real** com WebSocket
- **Rastreamento de dispositivos ativos** (última hora)
- **Envio de comandos remotos** para configuração dos equipamentos
- **Log detalhado** de todas as comunicações

## 🛠️ Instalação

### Pré-requisitos
- Node.js 16+ instalado
- NPM ou Yarn

### Passos

1. **Clone ou baixe o projeto**
```bash
cd IP_TERMINAL
```

2. **Instale as dependências**
```bash
npm install
```

3. **Inicie o sistema**
```bash
npm start
```

Ou para desenvolvimento com auto-reload:
```bash
npm run dev
```

4. **Teste o sistema (opcional)**
```bash
# Em outro terminal, execute o simulador de dispositivo
npm test
```

O simulador enviará mensagens de teste e você poderá ver o funcionamento em tempo real.

## 🔥 Configuração de Firewall

### Windows
Para permitir acesso de outros dispositivos na rede, adicione exceções no Windows Firewall:

```powershell
# Execute como Administrador
netsh advfirewall firewall add rule name="IP Terminal Web" dir=in action=allow protocol=TCP localport=3000
netsh advfirewall firewall add rule name="IP Terminal UDP" dir=in action=allow protocol=UDP localport=8080
```

### Verificação de Conectividade
De outro dispositivo na rede, teste:
```bash
# Teste da interface web (substitua pelo IP real)
curl http://192.168.2.4:3000

# Teste da porta UDP
nmap -p 8080 192.168.2.4
```

## 🚀 Uso

### Configuração dos Equipamentos

Configure seus equipamentos VIRLOC para enviar dados para:
- **IP**: IP do servidor onde está rodando o IP Terminal
- **Porta UDP**: `8080` (padrão)

### Interface Web

**Acesso Local:**
- `http://localhost:3000`

**Acesso na Rede Local:**
- `http://[IP_DA_MAQUINA]:3000`
- Exemplo: `http://192.168.2.4:3000`

> **📡 Acesso Remoto:** O servidor está configurado para aceitar conexões de outros dispositivos na mesma rede. O IP correto será exibido no console quando o servidor iniciar.

A interface possui:

#### 📡 Lista de Dispositivos Ativos
- Mostra dispositivos que enviaram dados na última hora
- **Layout simplificado**: ID do dispositivo, IP:porta e tempo da última mensagem
- Design limpo e fácil identificação
- Seleção rápida para envio de comandos

#### ⚡ Envio de Comandos

**Comando Individual:**
- Seleção do dispositivo de destino
- Input para digitação do comando
- Suporte a todos os comandos do protocolo XVM

**Envio por Arquivo:**
- Upload de arquivo .txt com múltiplos comandos
- Parser automático (comandos entre `>` e `<`)
- Ignora comentários com `//`
- **Envio síncrono** com timeout de 4s por comando
- **Sistema de retry** até 4 tentativas por comando
- **Controle de ID sequencial** por dispositivo (#8000+)
- Barra de progresso e status em tempo real
- Possibilidade de interromper envio

#### 📝 Área de Logs
- Visualização em tempo real de todas as mensagens
- **Formato padronizado**: `DD/MM/AAAA, HH:MM:SS | ID_DISPOSITIVO | MENSAGEM_COMPLETA`
- Indicação visual por cores: recebida (verde), enviada (azul), erro (vermelho)
- **Controle de ACK automático**: Checkbox para habilitar/desabilitar envio de ACK
- **Controles de scroll avançados**: Botões para ir ao topo/final, scroll suave
- **Indicador visual de posição**: Barra lateral mostra posição atual no log
- **Scrollbar personalizada**: Design moderno e responsivo
- Controles para pausar logs e limpar histórico

## 📨 Protocolo XVM Suportado

### Formato das Mensagens
```
>COMANDO;ID=dispositivo;#numero;*checksum<
```

### Tipos de Comando Suportados

#### Query (Q) - Consultas
- `QVR` - Versão do firmware
- `QSN` - Número de série  
- `QTF` - Status geral

#### Set (S) - Configurações
- `SSXP01` - Configurar parâmetro XP
- `STD...` - Configurar data/hora

#### Clear (C) - Limpeza
- `CXXX` - Limpar configurações

#### Response (R) - Respostas
- Processamento automático de respostas dos dispositivos

#### Get (G) - Estados
- Consultas de estados internos

### Características Implementadas

✅ **Validação de Checksum** - XOR de todos os caracteres  
✅ **Controle de ACK Automático** - Checkbox para habilitar/desabilitar envio de ACK  
✅ **Numeração de Mensagens** - 8000-FFFF para comandos do servidor  
✅ **Múltiplas Mensagens** - Suporte a comandos concatenados  
✅ **Detecção de Dispositivos** - Rastreamento automático por ID  

### 🎛️ Controle de ACK Automático

O sistema permite controlar o envio automático de mensagens ACK através de um checkbox na interface:

- **✅ Habilitado (padrão)**: Sistema envia ACK automaticamente para todas as mensagens recebidas (0001-7FFF)
- **❌ Desabilitado**: ACK não é enviado automaticamente, permitindo controle manual
- **Sincronização em tempo real**: Alterações são aplicadas imediatamente e sincronizadas entre todos os clientes conectados
- **Logs detalhados**: Registra quando ACK não é enviado devido à configuração  

## 🔧 Configuração

### Portas
- **UDP**: `8080` (configurável no `server.js`)
- **Web**: `3000` (configurável no `server.js`)

### Personalização

Edite as constantes no início do `server.js`:

```javascript
const UDP_PORT = 8080;     // Porta UDP para equipamentos
const WEB_PORT = 3000;     // Porta da interface web
const MAX_LOGS = 1000;     // Máximo de logs em memória
```

## 📊 Logs e Monitoramento

### Formato de Log Padronizado

Todas as mensagens seguem o formato:
```
DD/MM/AAAA, HH:MM:SS | ID_DISPOSITIVO | MENSAGEM_COMPLETA
```

**Exemplo:**
```
23/09/2025, 17:25:36 | 0913 | >RUV0001,-1987179,-04398238,00,02364,00002,270324193541,00000,00055,01224,----------,-----,VL7_GR_V2.0;ID=0913;#0022;*2A<
```

### Tipos de Log e Cores
- **RECEIVED** 🟢 - Mensagem recebida do equipamento (fundo verde)
- **SENT** 🔵 - Comando enviado para equipamento (fundo azul)
- **ERROR** 🔴 - Erro de parsing ou comunicação (fundo vermelho)
- **ACK** 🔵 - Confirmação enviada automaticamente (fundo azul)

### Características
- Timestamp em formato brasileiro (DD/MM/AAAA, HH:MM:SS)
- ID do dispositivo para fácil identificação
- Mensagem XVM completa preservada
- Separadores `|` para facilitar parsing
- Fonte monospace para alinhamento
- **Ordenação crescente**: Logs mais antigos no início, mais recentes no final
- Auto-scroll automático para as mensagens mais recentes

## 🔐 Segurança

- Interface web local (localhost)
- Validação de checksum em todas as mensagens
- Logs detalhados para auditoria
- Timeout automático de dispositivos inativos

## 🐛 Solução de Problemas

### Equipamento não aparece na lista
1. Verifique se está enviando para a porta UDP correta (8080)
2. Confirme que as mensagens seguem o formato XVM
3. Verifique logs de erro na interface

### Comando não é enviado
1. Selecione um dispositivo ativo na lista
2. Verifique se o comando está no formato correto
3. Confirme que o dispositivo respondeu recentemente

### Interface não carrega
1. Verifique se o servidor está rodando na porta 3000
2. Confirme que não há conflitos de porta
3. Consulte logs do console do servidor

## 📝 Exemplos de Uso

### Consultar versão do firmware
1. Selecione o dispositivo na interface
2. Digite: `QVR`
3. Clique em "Enviar"

### Configurar parâmetro
1. Selecione o dispositivo
2. Digite: `SSXP01`
3. Clique em "Enviar"

### Múltiplos comandos
```
SSXP01<>SSXP11<>STD090025000010000600<>QTF
```

## 📄 Envio de Comandos por Arquivo

### Formato do Arquivo TXT

O sistema suporta envio de múltiplos comandos através de arquivo .txt:

```txt
// Comentários são ignorados (linha iniciada com //)
// Comandos devem estar entre > e <

// Consultar informações básicas
>QVR<
>QSN<
>QTF<

// Comando comentado (NÃO será enviado)
//>SED215 UT58++ GS04++&&UT50++&&SG31++ BTT V8 {SCC21 5}{STB170 QCT59,7,5}{PFL_TEST_,2500,6,3000}<

// Comando ativo (SERÁ enviado)
>SED215 UT58++ GS04++&&UT50++&&SG31++ BTT V8 {SCC21 5}{STB170 QCT59,7,5}{TBEP0020100501500010}<

// Configurar parâmetros
>SSXP01<
>SSXP11<

// Múltiplos comandos na mesma linha
>QVR< >QSN<

// Consulta final
>QTF<
```

### Características do Envio por Arquivo

- **Parser Inteligente**: Extrai automaticamente comandos entre `>` e `<`
- **Comentários Completos**: Linhas começando com `//` são completamente ignoradas
- **Comandos Comentados**: Comandos precedidos por `//` são ignorados (ex: `//>QTF<`)
- **Envio Síncrono**: Aguarda resposta antes do próximo comando
- **Timeout**: 4 segundos por comando
- **Retry Automático**: Até 4 tentativas por comando
- **IDs Sequenciais**: Controle automático de IDs de mensagem (#8000+)
- **Progresso Visual**: Barra de progresso e status em tempo real
- **Controle Total**: Possibilidade de parar envio a qualquer momento

### Estados do Envio

- **🔵 Processando**: Enviando comandos sequencialmente
- **🟢 Sucesso**: Todos os comandos enviados com êxito
- **🔴 Erro**: Falha após esgotar tentativas
- **⏸️ Interrompido**: Envio cancelado pelo usuário

## 🤝 Suporte

Para suporte ou dúvidas:
1. Consulte os logs da interface web
2. Verifique os logs do console do servidor
3. Confirme configuração dos equipamentos

---

**Desenvolvido para sistemas de telemetria VIRLOC com protocolo XVM**
