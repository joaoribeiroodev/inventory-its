const { Router } = require('express');
const { autenticarOpcional, autenticar, autorizar } = require('../middlewares/auth');
const { limiteLogsCliente } = require('../middlewares/rateLimit');
const logs = require('../controllers/logs.controller');

const router = Router();

// POST não exige login (autenticarOpcional) — ver comentário no
// controller: um erro pode acontecer antes do login ser concluído.
// Rate limit porque essa é a única rota do sistema que aceita
// chamada sem autenticação nenhuma (ver auditoria QA — 02/12/2026).
router.post('/', limiteLogsCliente, autenticarOpcional, logs.registrarLogCliente);

// Consultar o histórico é restrito a admin (tela de Monitoramento).
router.get('/', autenticar, autorizar('admin'), logs.listar);
router.get('/resumo', autenticar, autorizar('admin'), logs.resumo);

module.exports = router;
