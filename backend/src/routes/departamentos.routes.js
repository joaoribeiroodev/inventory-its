const { Router } = require('express');
const { autenticar, autorizar } = require('../middlewares/auth');
const departamentos = require('../controllers/departamentos.controller');

const router = Router();

router.use(autenticar);

// Qualquer papel autenticado pode listar (cada um só vê o que tem
// acesso — ver controller) — é o que alimenta os seletores de
// departamento nas telas de item/evento.
router.get('/', departamentos.listar);

// Criar/editar/excluir departamento é configuração de sistema —
// restrito a admin (TI), mesmo gerência não tem esse acesso (ver
// hierarquia de papéis no schema.prisma).
router.post('/', autorizar('admin'), departamentos.criar);
router.put('/:id', autorizar('admin'), departamentos.atualizar);
router.delete('/:id', autorizar('admin'), departamentos.excluir);

module.exports = router;
