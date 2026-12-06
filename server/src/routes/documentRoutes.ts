import express from 'express';
import {
  getDocuments,
  uploadDocument,
  getDocumentById,
  downloadDocument,
  viewDocument,
  deleteDocument,
  updateDocument,
  convertSavedDocumentToWord,
  convertUploadedFileToWord
} from '../controllers/documentController';

const router = express.Router();

router.get('/', getDocuments);
router.post('/', uploadDocument);
router.post('/convert-word', convertUploadedFileToWord);
router.get('/:id', getDocumentById);
router.put('/:id', updateDocument);
router.patch('/:id', updateDocument);
router.get('/:id/download', downloadDocument);
router.get('/:id/view', viewDocument);
router.get('/:id/file', viewDocument);
router.get('/:id/convert-word', convertSavedDocumentToWord);
router.delete('/:id', deleteDocument);

export default router;
