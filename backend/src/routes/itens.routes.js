const { Router } = require('express');
const { autenticar, autorizar } = require('../middlewares/auth');
const itens = require('../controllers/itens.controller');

const router = Router();

router.use(autenticar);

router.get('/sync', itens.sync);
router.get('/exportar/xlsx', itens.exportarXlsx);
router.get('/', itens.listar);
router.get('/:id', itens.buscarPorId);
// Histórico de movimentação é visível só de encarregado(a) pra cima —
// operador(a) cadastra/opera itens, mas não enxerga o histórico
// completo (quem mexeu, quando, de onde pra onde).
router.get('/:id/eventos', autorizar('admin', 'gerencia', 'supervisor', 'encarregado'), itens.listarHistorico);

// Cadastro/edição/movimentação: todo papel operacional pode, dentro
// do escopo de departamento que já é checado no controller — não
// faz sentido travar por papel aqui e de novo por departamento lá.
router.post('/', autorizar('admin', 'gerencia', 'supervisor', 'encarregado', 'operador'), itens.criar);
router.put('/:id', autorizar('admin', 'gerencia', 'supervisor', 'encarregado', 'operador'), itens.atualizar);
router.post('/:id/movimentar', itens.registrarMovimentacao);

// Exclusão é restrita a admin/gerência — ação destrutiva e
// irreversível (apaga também o histórico de movimentação do item,
// em cascata). Encarregado/supervisor fazem o inventário, não
// apagam cadastro.
router.delete('/:id', autorizar('admin', 'gerencia'), itens.excluir);
router.post('/excluir-lote', autorizar('admin', 'gerencia'), itens.excluirVarios);

module.exports = router;
