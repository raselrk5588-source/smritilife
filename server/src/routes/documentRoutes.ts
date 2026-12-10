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
  convertUploadedFileToWord,
  convertTextToPdfEndpoint,
  exportTextToFileEndpoint,
  convertSavedDocumentEndpoint,
  resizeImageEndpoint,
  imagesToPdfEndpoint
} from '../controllers/documentController';

const router = express.Router();

router.get('/', getDocuments);
router.post('/', uploadDocument);
router.post('/convert-word', convertUploadedFileToWord);
router.post('/text-to-pdf', convertTextToPdfEndpoint);
router.post('/text-export', exportTextToFileEndpoint);
router.post('/image-resize', resizeImageEndpoint);
router.post('/images-to-pdf', imagesToPdfEndpoint);
router.get('/:id', getDocumentById);
router.put('/:id', updateDocument);
router.patch('/:id', updateDocument);
router.get('/:id/download', downloadDocument);
router.get('/:id/view', viewDocument);
router.get('/:id/file', viewDocument);
router.get('/:id/convert-word', convertSavedDocumentToWord);
router.get('/:id/convert', convertSavedDocumentEndpoint);
router.delete('/:id', deleteDocument);

export default router;
