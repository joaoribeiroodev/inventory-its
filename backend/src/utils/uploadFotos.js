// Configuração do multer pra upload de fotos (cadastro/confirmação —
// ver model Foto no schema.prisma). Armazenamento em disco local,
// numa pasta que no self-hosted (ver docker-compose.yml) é montada
// num volume Docker próprio — sobrevive a rebuild da imagem, não
// precisa de bucket externo (S3/R2/etc.) pra essa primeira versão.
// Se um dia precisar escalar pra storage de objetos, só troca o
// "storage" do multer aqui — o resto da API (Foto.url como caminho
// servido estaticamente) não muda.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');

const PASTA_UPLOADS = process.env.UPLOADS_DIR || path.join(__dirname, '..', '..', 'uploads');

if (!fs.existsSync(PASTA_UPLOADS)) {
    fs.mkdirSync(PASTA_UPLOADS, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, PASTA_UPLOADS),
    filename: (req, file, cb) => {
        const extensao = path.extname(file.originalname || '').toLowerCase() || '.jpg';
        cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${extensao}`);
    },
});

const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

const upload = multer({
    storage,
    limits: { fileSize: 12 * 1024 * 1024 }, // 12MB — foto de celular cabe folgado
    fileFilter: (req, file, cb) => {
        if (!TIPOS_ACEITOS.includes(file.mimetype)) {
            return cb(new Error('Formato de imagem não suportado (use JPEG, PNG, WEBP ou HEIC)'));
        }
        cb(null, true);
    },
});

module.exports = { upload, PASTA_UPLOADS };
