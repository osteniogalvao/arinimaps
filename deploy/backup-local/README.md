# Cópias privadas no disco da VPS

O cron do host grava sob `/var/backups/arini-local`, com acesso exclusivo de root. O banco fica em um par de dumps AES-256-GCM. Os objetos do Supabase Storage ficam em um tar cifrado pelo GnuPG com AES-256 e verificação de integridade. A mesma `BACKUP_CHAVE` de `/opt/arini/app.env` abre as duas cópias. A recuperação após perda da VPS requer a chave guardada em cofre e uma cópia fora do servidor.

## Instalação

No host Linux com Docker, Python 3 e GnuPG, instale os arquivos desta pasta. Mantenha os scripts de backup e o certificado do pooler PostgreSQL no diretório `/opt/arini/scripts/`. O nome absoluto do certificado em `BACKUP_PGSSLROOTCERT` deve corresponder ao arquivo montado em `/app/scripts/` dentro do contêiner.

```sh
install -d -m 0700 /opt/arini-backup-local
install -m 0600 deploy/backup-local/{arquivos.py,executar.py,Dockerfile,package.json,package-lock.json} /opt/arini-backup-local/
docker build -t arini-backup-local:pg17 /opt/arini-backup-local
/usr/bin/python3 /opt/arini-backup-local/executar.py banco --sem-retencao
/usr/bin/python3 /opt/arini-backup-local/executar.py arquivos --sem-retencao
install -m 0644 deploy/backup-local/arini-backup.cron /etc/cron.d/arini-backup
```

O agendamento usa o fuso do servidor, com banco às 03h30 e objetos às 04h00. Um bloqueio impede sobreposição. O processo reconstrói a imagem se ela desaparecer. Verifique `/var/log/arini-backup.log` e `journalctl -t arini-backup` em caso de falha.

## Validação e retenção

Uma geração ganha o marcador `.completo` após conferir os dois dumps com `pg_restore` ou, no caso dos objetos, depois da leitura de cada objeto, comparação do inventário antes e depois e decifragem integral. A geração passa de uma pasta temporária para a definitiva com uma renomeação atômica no mesmo disco. O backup interrompe antes de iniciar quando o espaço disponível cai abaixo de 6 GiB.

A retenção considera apenas gerações completas reconhecidas dentro da nova pasta do respectivo tipo. Conserva os sete dias de geração mais recentes, os domingos por 31 dias e o primeiro dia do mês por 366 dias. Use `--sem-retencao` para produzir uma cópia sem limpar gerações anteriores.

## Recuperação

Para o banco, siga o procedimento de restauração do par em `docs/BACKUP.md`. Para os objetos, em uma máquina privada, crie um destino vazio e escolha o arquivo de uma geração completa. O GnuPG pedirá a senha pelo agente.

```sh
umask 077
mkdir recuperacao-arini
set -o pipefail
gpg --decrypt /caminho/da/geracao/arquivos.tar.gpg | tar --no-same-owner -xf - -C recuperacao-arini
```

O diretório `objetos/` contém os caminhos por bucket. O arquivo `inventario.json` contém os buckets (inclusive os vazios), os identificadores, os tamanhos e as versões observadas na cópia. A restauração dos objetos nos buckets de um ambiente de recuperação é uma etapa separada.
