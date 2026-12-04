const { Router } = require('express');
const { autenticar } = require('../middlewares/auth');
const { upload } = require('../utils/uploadFotos');
const fotos = require('../controllers/fotos.controller');

const router = Router();

router.use(autenticar);

// autorizarUploadFoto roda ANTES do multer — ver comentário no
// controller (achado de auditoria 04/12/2026): sem essa ordem, o
// multer gravava o arquivo em disco antes de qualquer checagem de
// permissão.
router.post('/itens/:id/fotos', fotos.autorizarUploadFoto, upload.single('foto'), fotos.enviar);
router.delete('/fotos/:id', fotos.excluir);

module.exports = router;
