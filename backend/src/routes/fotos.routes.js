const { Router } = require('express');
const { autenticar } = require('../middlewares/auth');
const { upload } = require('../utils/uploadFotos');
const fotos = require('../controllers/fotos.controller');

const router = Router();

router.use(autenticar);

router.post('/itens/:id/fotos', upload.single('foto'), fotos.enviar);
router.delete('/fotos/:id', fotos.excluir);

module.exports = router;
