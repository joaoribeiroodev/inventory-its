const { Router } = require('express');
const { autenticar, autorizar } = require('../middlewares/auth');
const usuarios = require('../controllers/usuarios.controller');

const router = Router();

router.use(autenticar);

// Fase 3 (ver usuarios.controller.js#listarEquipe) — única rota deste
// arquivo aberta além de admin, precisa vir ANTES do
// autorizar('admin') abaixo (que bloquearia tudo que vem depois dele).
router.get('/equipe', autorizar('admin', 'gerencia', 'supervisor'), usuarios.listarEquipe);

router.use(autorizar('admin')); // toda a gestão de usuários é restrita a admin

router.get('/', usuarios.listar);
router.post('/', usuarios.criar);
router.put('/:id', usuarios.atualizar);

module.exports = router;
